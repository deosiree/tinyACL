import type { ACLDecision, ACLEntry, EntryTrace } from '../api/acl';

export interface ACLCheckRequest {
  user_id: number;
  base_role: 'admin' | 'member' | 'guest';
  resource_type: 'doc' | 'feature';
  resource_id: number;
  owner_id?: number;
  visibility?: 'private' | 'team' | 'public';
  action: string;
  now?: Date;
}

const OWNER_ACTIONS = new Set(['read', 'edit', 'share', 'delete']);

/**
 * 与后端 Go `internal/acl/engine.go` 语义 1:1 对齐的 8 层精准度 + 黑白名单覆盖 ACL 引擎。
 */
export function evaluateACL(entries: ACLEntry[], req: ACLCheckRequest): ACLDecision {
  const now = req.now || new Date();
  const userIDStr = String(req.user_id);

  const traces: EntryTrace[] = [];
  let userDeny: ACLEntry | null = null;
  let userAllow: ACLEntry | null = null;
  let groupDeny: ACLEntry | null = null;
  let groupAllow: ACLEntry | null = null;

  for (const e of entries) {
    if (e.resource_type !== req.resource_type || e.resource_id !== req.resource_id) continue;
    if (e.action !== '*' && e.action !== req.action) continue;

    const isUserMatch = e.principal_type === 'user' && e.principal_id === userIDStr;
    const isGroupMatch =
      (e.principal_type === 'group' && e.principal_id === req.base_role) ||
      (e.principal_type === 'everyone' && e.principal_id === '*');
    if (!isUserMatch && !isGroupMatch) continue;

    const expired = Boolean(e.expires_at && now.getTime() > new Date(e.expires_at).getTime());
    traces.push({
      entry_id: e.id,
      principal_type: e.principal_type,
      principal_id: e.principal_id,
      principal_name: e.principal_name,
      action: e.action,
      effect: e.effect,
      expires_at: e.expires_at,
      expired,
      matched: !expired,
      note: e.note,
    });

    if (expired) continue;

    if (isUserMatch) {
      if (e.effect === 'deny' && !userDeny) userDeny = e;
      else if (e.effect === 'allow' && !userAllow) userAllow = e;
    } else if (isGroupMatch) {
      if (e.effect === 'deny' && !groupDeny) groupDeny = e;
      else if (e.effect === 'allow' && !groupAllow) groupAllow = e;
    }
  }

  // 1. User-level Explicit Deny (Blacklist)
  if (userDeny) {
    return {
      allowed: false,
      matched_layer: 'user_deny',
      matched_entry: userDeny,
      reason: `命中用户黑名单覆盖 (ACL #${userDeny.id})：${userDeny.note || '显式拒绝该用户访问'}`,
      checked_entries: traces,
    };
  }

  // 2. User-level Explicit Allow (Whitelist / Share)
  if (userAllow) {
    return {
      allowed: true,
      matched_layer: 'user_allow',
      matched_entry: userAllow,
      reason: `命中用户白名单/点对点分享 (ACL #${userAllow.id})：${userAllow.note || '特例授权允许'}`,
      checked_entries: traces,
    };
  }

  // 3. Owner
  if (req.owner_id && req.owner_id === req.user_id && OWNER_ACTIONS.has(req.action)) {
    return {
      allowed: true,
      matched_layer: 'owner',
      reason: `当前用户是资源所有者（Owner），默认拥有 ${req.action} 权限`,
      checked_entries: traces,
    };
  }

  // 4. Group / Everyone Deny
  if (groupDeny) {
    return {
      allowed: false,
      matched_layer: 'group_deny',
      matched_entry: groupDeny,
      reason: `命中分组黑名单 (ACL #${groupDeny.id}, ${groupDeny.principal_type}:${groupDeny.principal_id})：${groupDeny.note || '该分组默认禁止'}`,
      checked_entries: traces,
    };
  }

  // 5. Group / Everyone Allow
  if (groupAllow) {
    return {
      allowed: true,
      matched_layer: 'group_allow',
      matched_entry: groupAllow,
      reason: `命中分组白名单 (ACL #${groupAllow.id}, ${groupAllow.principal_type}:${groupAllow.principal_id})：${groupAllow.note || '分组授权允许'}`,
      checked_entries: traces,
    };
  }

  // 6. Resource Visibility Baseline
  if (req.resource_type === 'doc' && req.action === 'read') {
    if (req.visibility === 'public') {
      return {
        allowed: true,
        matched_layer: 'visibility',
        reason: '资源可见性为 public（公开），允许所有已登录用户读取',
        checked_entries: traces,
      };
    }
    if (req.visibility === 'team' && (req.base_role === 'member' || req.base_role === 'admin')) {
      return {
        allowed: true,
        matched_layer: 'visibility',
        reason: '资源可见性为 team（团队可见），当前团队成员默认可读',
        checked_entries: traces,
      };
    }
  }

  // 7. Admin Fallback
  if (req.base_role === 'admin') {
    return {
      allowed: true,
      matched_layer: 'admin',
      reason: '租户空间管理员兜底放行',
      checked_entries: traces,
    };
  }

  // 8. Default Deny
  if (traces.some((t) => t.expired)) {
    return {
      allowed: false,
      matched_layer: 'default_deny',
      reason: `历史临时分享已过期，且无其他有效授权（默认拒绝：${req.resource_type}:${req.action}）`,
      checked_entries: traces,
    };
  }

  return {
    allowed: false,
    matched_layer: 'default_deny',
    reason: `未命中任何 ACL 分享或可见性规则（默认拒绝：${req.resource_type}#${req.resource_id}:${req.action}）`,
    checked_entries: traces,
  };
}
