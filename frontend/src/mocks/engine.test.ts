import { beforeEach, describe, expect, it } from 'vitest';
import { evaluateACL } from './engine';
import { buildSeedACLEntries } from './fixtures';
import { handleMockRequest, mockDb, MockHttpError } from './mockServer';

describe('Frontend ACL Engine & Mock Server parity', () => {
  beforeEach(() => {
    mockDb.reset();
  });

  it('allows zhangsan via user_allow whitelist on private doc #1 and denies lisi via user_deny blacklist on team doc #2', () => {
    const entries = buildSeedACLEntries();

    const d1 = evaluateACL(entries, {
      user_id: 3, base_role: 'member', resource_type: 'doc', resource_id: 1, owner_id: 2, visibility: 'private', action: 'read',
    });
    expect(d1.allowed).toBe(true);
    expect(d1.matched_layer).toBe('user_allow');

    const d2 = evaluateACL(entries, {
      user_id: 4, base_role: 'member', resource_type: 'doc', resource_id: 2, owner_id: 2, visibility: 'team', action: 'read',
    });
    expect(d2.allowed).toBe(false);
    expect(d2.matched_layer).toBe('user_deny');
  });

  it('allows feature whitelist override for zhangsan over group_deny, while blocking wangwu', () => {
    const entries = buildSeedACLEntries();

    const dZhang = evaluateACL(entries, {
      user_id: 3, base_role: 'member', resource_type: 'feature', resource_id: 0, action: 'export',
    });
    expect(dZhang.allowed).toBe(true);
    expect(dZhang.matched_layer).toBe('user_allow');

    const dWang = evaluateACL(entries, {
      user_id: 5, base_role: 'member', resource_type: 'feature', resource_id: 0, action: 'export',
    });
    expect(dWang.allowed).toBe(false);
    expect(dWang.matched_layer).toBe('group_deny');
  });

  it('honors active temporary share and rejects expired share with expired trace', () => {
    const entries = buildSeedACLEntries();

    const active = evaluateACL(entries, {
      user_id: 6, base_role: 'guest', resource_type: 'doc', resource_id: 1, owner_id: 2, visibility: 'private', action: 'read',
    });
    expect(active.allowed).toBe(true);

    const expired = evaluateACL(entries, {
      user_id: 6, base_role: 'guest', resource_type: 'doc', resource_id: 3, owner_id: 2, visibility: 'private', action: 'read',
    });
    expect(expired.allowed).toBe(false);
    expect(expired.checked_entries[0]?.expired).toBe(true);
  });

  it('runs Mock API end-to-end login, feature export whitelist, and 403 blacklist enforcement', async () => {
    const loginZhang = await handleMockRequest<{ credential: { access_token: string } }>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify({ tenant_code: 'default', username: 'zhangsan', password: 'demo123' }) },
      new Headers(),
    );
    const zhangHeaders = new Headers({ Authorization: `Bearer ${loginZhang.credential.access_token}` });

    // 张三白名单可导出
    const exp = await handleMockRequest<{ decision: { matched_layer: string } }>(
      '/api/features/export',
      { method: 'POST' },
      zhangHeaders,
    );
    expect(exp.decision.matched_layer).toBe('user_allow');

    // 王五无白名单被 403 拦截
    const loginWang = await handleMockRequest<{ credential: { access_token: string } }>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify({ tenant_code: 'default', username: 'wangwu', password: 'demo123' }) },
      new Headers(),
    );
    await expect(
      handleMockRequest('/api/features/export', { method: 'POST' }, new Headers({ Authorization: `Bearer ${loginWang.credential.access_token}` })),
    ).rejects.toThrow(MockHttpError);
  });
});
