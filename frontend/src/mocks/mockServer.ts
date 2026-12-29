import type {
  ACLDecision,
  ACLEntry,
  CheckLabPayload,
  CreateACLEntryPayload,
  ResourceItem,
  ResourcePayload,
  ResourceWithACL,
  UserProfile,
} from '../api/acl';
import { evaluateACL } from './engine';
import { buildSeedACLEntries, SEED_RESOURCES, SEED_USERS } from './fixtures';

interface MockUserRecord extends UserProfile {
  tenant_code: string;
  password: string;
}

class MockACLDatabase {
  users: MockUserRecord[] = [];
  resources: ResourceItem[] = [];
  entries: ACLEntry[] = [];
  nextUserId = 100;
  nextResourceId = 100;
  nextEntryId = 100;

  constructor() {
    this.reset();
  }

  reset() {
    this.users = structuredClone(SEED_USERS);
    this.resources = structuredClone(SEED_RESOURCES);
    this.entries = buildSeedACLEntries();
    this.nextUserId = 100;
    this.nextResourceId = 100;
    this.nextEntryId = 100;
  }
}

export const mockDb = new MockACLDatabase();

export class MockHttpError extends Error {
  status: number;
  decision?: ACLDecision;

  constructor(status: number, message: string, decision?: ACLDecision) {
    super(message);
    this.status = status;
    this.decision = decision;
  }
}

function stripSecret(u: MockUserRecord): UserProfile {
  const { password: _p, tenant_code: _tc, ...profile } = u;
  return structuredClone(profile);
}

function getAuthenticatedUser(headers: Headers): MockUserRecord {
  const auth = headers.get('Authorization') || '';
  const m = auth.match(/^Bearer\s+mock_acl_token_(\d+)$/);
  if (!m) throw new MockHttpError(401, 'unauthenticated');
  const uid = Number(m[1]);
  const user = mockDb.users.find((u) => u.id === uid && u.status === 1);
  if (!user) throw new MockHttpError(401, 'unauthenticated');
  return user;
}

function computeFeatures(tenantId: number, user: UserProfile): Record<string, ACLDecision> {
  const entries = mockDb.entries.filter((e) => e.tenant_id === tenantId);
  return {
    export: evaluateACL(entries, {
      user_id: user.id,
      base_role: user.base_role,
      resource_type: 'feature',
      resource_id: 0,
      action: 'export',
    }),
  };
}

export async function handleMockRequest<T>(url: string, init: RequestInit, headers: Headers): Promise<T> {
  const method = (init.method || 'GET').toUpperCase();
  const parsedUrl = new URL(url, 'http://mock.local');
  const path = parsedUrl.pathname;
  const body = init.body ? JSON.parse(String(init.body)) : undefined;

  if (method === 'POST' && path === '/api/auth/login') {
    const { tenant_code, username, password } = body as { tenant_code: string; username: string; password: string };
    const found = mockDb.users.find(
      (u) => u.tenant_code === tenant_code && u.username === username && u.password === password,
    );
    if (!found) throw new MockHttpError(401, 'invalid tenant, username, or password');
    if (found.status !== 1) throw new MockHttpError(403, 'tenant or user is disabled');
    const profile = stripSecret(found);
    return {
      credential: { auth_mode: 'jwt', access_token: `mock_acl_token_${found.id}`, expires_in: 7200 },
      user: profile,
      features: computeFeatures(found.tenant_id, profile),
    } as T;
  }

  if (method === 'POST' && path === '/api/auth/logout') {
    return null as T;
  }

  const user = getAuthenticatedUser(headers);
  const tenantEntries = () => mockDb.entries.filter((e) => e.tenant_id === user.tenant_id);

  if (method === 'GET' && path === '/api/me') {
    const profile = stripSecret(user);
    return { user: profile, features: computeFeatures(user.tenant_id, profile) } as T;
  }

  // Resources
  if (method === 'GET' && path === '/api/resources') {
    const includeDenied = parsedUrl.searchParams.get('include_denied') === 'true';
    const entries = tenantEntries().filter((e) => e.resource_type === 'doc');
    const actions = ['read', 'edit', 'share', 'delete'];
    const items: ResourceWithACL[] = [];

    for (const rawDoc of mockDb.resources.filter((d) => d.tenant_id === user.tenant_id)) {
      const doc = structuredClone(rawDoc);
      const docEntries = entries.filter((e) => e.resource_id === doc.id);
      const action_decisions: Record<string, ACLDecision> = {};
      const allowed_actions: string[] = [];

      for (const act of actions) {
        const d = evaluateACL(docEntries, {
          user_id: user.id,
          base_role: user.base_role,
          resource_type: 'doc',
          resource_id: doc.id,
          owner_id: doc.owner_id,
          visibility: doc.visibility,
          action: act,
        });
        action_decisions[act] = d;
        if (d.allowed) allowed_actions.push(act);
      }

      const readable = action_decisions.read.allowed;
      if (!readable && !includeDenied) continue;
      if (!readable) doc.content = '【ACL 访问受限：无读取权限或命中黑名单覆盖】';
      items.push({ ...doc, readable, allowed_actions, action_decisions, entries: docEntries });
    }
    return items as T;
  }

  if (method === 'POST' && path === '/api/resources') {
    if (user.base_role === 'guest') {
      throw new MockHttpError(403, '外部访客不可新建文档，仅可访问被分享的资源');
    }
    const payload = body as ResourcePayload;
    const created: ResourceItem = {
      id: mockDb.nextResourceId++,
      tenant_id: user.tenant_id,
      title: payload.title.trim(),
      folder: payload.folder || '通用空间',
      visibility: payload.visibility || 'private',
      owner_id: user.id,
      owner_name: user.nickname || user.username,
      content: payload.content || '',
    };
    mockDb.resources.push(created);
    return structuredClone(created) as T;
  }

  const resMatch = path.match(/^\/api\/resources\/(\d+)$/);
  if (resMatch) {
    const rid = Number(resMatch[1]);
    const doc = mockDb.resources.find((d) => d.id === rid && d.tenant_id === user.tenant_id);
    if (!doc) throw new MockHttpError(404, 'resource not found');

    if (method === 'PUT') {
      const d = evaluateACL(tenantEntries(), {
        user_id: user.id,
        base_role: user.base_role,
        resource_type: 'doc',
        resource_id: doc.id,
        owner_id: doc.owner_id,
        visibility: doc.visibility,
        action: 'edit',
      });
      if (!d.allowed) throw new MockHttpError(403, d.reason, d);
      const payload = body as ResourcePayload;
      Object.assign(doc, {
        title: payload.title || doc.title,
        folder: payload.folder || doc.folder,
        visibility: payload.visibility || doc.visibility,
        content: payload.content ?? doc.content,
      });
      return { resource: structuredClone(doc), decision: d } as T;
    }

    if (method === 'DELETE') {
      const d = evaluateACL(tenantEntries(), {
        user_id: user.id,
        base_role: user.base_role,
        resource_type: 'doc',
        resource_id: doc.id,
        owner_id: doc.owner_id,
        visibility: doc.visibility,
        action: 'delete',
      });
      if (!d.allowed) throw new MockHttpError(403, d.reason, d);
      mockDb.resources = mockDb.resources.filter((x) => x.id !== rid);
      mockDb.entries = mockDb.entries.filter((e) => !(e.resource_type === 'doc' && e.resource_id === rid));
      return { decision: d } as T;
    }
  }

  // Feature Export Override
  if (method === 'POST' && path === '/api/features/export') {
    const d = evaluateACL(tenantEntries(), {
      user_id: user.id,
      base_role: user.base_role,
      resource_type: 'feature',
      resource_id: 0,
      action: 'export',
    });
    if (!d.allowed) throw new MockHttpError(403, d.reason, d);
    return {
      exported_at: new Date().toISOString(),
      summary: '已成功导出全量协作空间统计报表',
      decision: d,
    } as T;
  }

  // ACL Entries
  if (method === 'GET' && path === '/api/acl/entries') {
    const resType = parsedUrl.searchParams.get('resource_type');
    const resIdStr = parsedUrl.searchParams.get('resource_id');
    let list = tenantEntries();
    if (resType) list = list.filter((e) => e.resource_type === resType);
    if (resIdStr !== null && resIdStr !== '') list = list.filter((e) => e.resource_id === Number(resIdStr));
    return structuredClone(list.sort((a, b) => b.id - a.id)) as T;
  }

  if (method === 'POST' && path === '/api/acl/entries') {
    const payload = body as CreateACLEntryPayload;
    let resName = `全局功能 (${payload.action})`;

    if (payload.resource_type === 'feature') {
      if (user.base_role !== 'admin') throw new MockHttpError(403, '仅管理员可配置功能级黑白名单补丁');
    } else {
      const doc = mockDb.resources.find((d) => d.id === payload.resource_id && d.tenant_id === user.tenant_id);
      if (!doc) throw new MockHttpError(404, 'resource not found');
      const d = evaluateACL(tenantEntries(), {
        user_id: user.id,
        base_role: user.base_role,
        resource_type: 'doc',
        resource_id: doc.id,
        owner_id: doc.owner_id,
        visibility: doc.visibility,
        action: 'share',
      });
      if (!d.allowed) throw new MockHttpError(403, d.reason, d);
      resName = doc.title;
    }

    let principalName = payload.principal_id;
    let principalId = payload.principal_id;
    if (payload.principal_type === 'user') {
      const targetUser = mockDb.users.find((u) => u.id === Number(payload.principal_id) && u.tenant_id === user.tenant_id);
      if (!targetUser) throw new MockHttpError(404, 'target user not found');
      principalName = targetUser.nickname;
    } else if (payload.principal_type === 'group') {
      principalName = `分组 (${payload.principal_id})`;
    } else {
      principalId = '*';
      principalName = '全员 (*)';
    }

    const created: ACLEntry = {
      id: mockDb.nextEntryId++,
      tenant_id: user.tenant_id,
      resource_type: payload.resource_type,
      resource_id: payload.resource_type === 'feature' ? 0 : payload.resource_id,
      resource_name: resName,
      principal_type: payload.principal_type,
      principal_id: principalId,
      principal_name: principalName,
      action: payload.action,
      effect: payload.effect,
      expires_at: payload.expires_at || null,
      granted_by: user.id,
      granted_by_name: user.nickname || user.username,
      note: payload.note || '',
    };
    mockDb.entries.push(created);
    return structuredClone(created) as T;
  }

  const entryMatch = path.match(/^\/api\/acl\/entries\/(\d+)$/);
  if (entryMatch && method === 'DELETE') {
    const eid = Number(entryMatch[1]);
    const entry = mockDb.entries.find((e) => e.id === eid && e.tenant_id === user.tenant_id);
    if (!entry) throw new MockHttpError(404, 'acl entry not found');
    if (entry.resource_type === 'feature') {
      if (user.base_role !== 'admin') throw new MockHttpError(403, '仅管理员可撤销功能级 ACL 条目');
    } else {
      const doc = mockDb.resources.find((d) => d.id === entry.resource_id && d.tenant_id === user.tenant_id);
      if (doc) {
        const d = evaluateACL(tenantEntries(), {
          user_id: user.id,
          base_role: user.base_role,
          resource_type: 'doc',
          resource_id: doc.id,
          owner_id: doc.owner_id,
          visibility: doc.visibility,
          action: 'share',
        });
        if (!d.allowed) throw new MockHttpError(403, d.reason, d);
      }
    }
    mockDb.entries = mockDb.entries.filter((e) => e.id !== eid);
    return null as T;
  }

  // Check Lab
  if (method === 'POST' && path === '/api/acl/check') {
    const payload = body as CheckLabPayload;
    const targetUser = mockDb.users.find((u) => u.id === payload.user_id && u.tenant_id === user.tenant_id);
    if (!targetUser) throw new MockHttpError(404, 'user not found');
    let ownerId: number | undefined;
    let visibility: 'private' | 'team' | 'public' | undefined;
    if (payload.resource_type === 'doc') {
      const doc = mockDb.resources.find((d) => d.id === payload.resource_id && d.tenant_id === user.tenant_id);
      if (!doc) throw new MockHttpError(404, 'resource not found');
      ownerId = doc.owner_id;
      visibility = doc.visibility;
    }
    return evaluateACL(tenantEntries(), {
      user_id: targetUser.id,
      base_role: targetUser.base_role,
      resource_type: payload.resource_type,
      resource_id: payload.resource_type === 'feature' ? 0 : payload.resource_id,
      owner_id: ownerId,
      visibility,
      action: payload.action,
    }) as T;
  }

  // Users
  if (method === 'GET' && path === '/api/users') {
    return mockDb.users.filter((u) => u.tenant_id === user.tenant_id).map(stripSecret) as T;
  }

  if (method === 'POST' && path === '/api/users') {
    if (user.base_role !== 'admin') throw new MockHttpError(403, 'forbidden: admin required');
    const payload = body as {
      username: string;
      password: string;
      nickname: string;
      email: string;
      base_role: 'admin' | 'member' | 'guest';
      status: number;
    };
    if (mockDb.users.some((u) => u.tenant_id === user.tenant_id && u.username === payload.username)) {
      throw new MockHttpError(409, 'username already exists');
    }
    const created: MockUserRecord = {
      id: mockDb.nextUserId++,
      tenant_id: user.tenant_id,
      tenant_code: user.tenant_code,
      username: payload.username,
      password: payload.password,
      nickname: payload.nickname || payload.username,
      email: payload.email || '',
      base_role: payload.base_role || 'member',
      status: payload.status ?? 1,
    };
    mockDb.users.push(created);
    return stripSecret(created) as T;
  }

  const userMatch = path.match(/^\/api\/users\/(\d+)$/);
  if (userMatch) {
    if (user.base_role !== 'admin') throw new MockHttpError(403, 'forbidden: admin required');
    const uid = Number(userMatch[1]);
    const target = mockDb.users.find((u) => u.id === uid && u.tenant_id === user.tenant_id);
    if (!target) throw new MockHttpError(404, 'user not found');

    if (method === 'PUT') {
      const payload = body as {
        nickname: string;
        email: string;
        password?: string;
        base_role: 'admin' | 'member' | 'guest';
        status: number;
      };
      Object.assign(target, {
        nickname: payload.nickname,
        email: payload.email,
        base_role: payload.base_role,
        status: payload.status,
      });
      if (payload.password) target.password = payload.password;
      return stripSecret(target) as T;
    }

    if (method === 'DELETE') {
      if (uid === user.id) throw new MockHttpError(400, 'cannot delete current login user');
      mockDb.users = mockDb.users.filter((u) => u.id !== uid);
      return null as T;
    }
  }

  throw new MockHttpError(404, `mock route not found: ${method} ${path}`);
}
