import type { ACLEntry, ResourceItem, UserProfile } from '../api/acl';

export interface DemoAccount {
  label: string;
  tenantCode: string;
  username: string;
  password: string;
  badges: string[];
  desc: string;
}

export interface CheckLabPreset {
  id: string;
  title: string;
  desc: string;
  expected: 'ALLOW' | 'DENY';
  userId: number;
  resourceType: 'doc' | 'feature';
  resourceId: number;
  action: string;
}

export const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    label: '空间管理员',
    tenantCode: 'default',
    username: 'admin',
    password: 'admin123',
    badges: ['Admin', '全局管理'],
    desc: '可管理用户、全局 ACL 授权表及功能级黑白名单补丁',
  },
  {
    label: '艾丽丝（文档所有者）',
    tenantCode: 'default',
    username: 'alice',
    password: 'demo123',
    badges: ['Member', 'Owner'],
    desc: '多份私有/团队文档所有者，可为单篇文档配置白名单分享与黑名单拉黑',
  },
  {
    label: '张三（白名单特例）',
    tenantCode: 'default',
    username: 'zhangsan',
    password: 'demo123',
    badges: ['Member', '白名单主角'],
    desc: '被特例分享私有路线图（读+改），且拥有「批量导出报表」个人白名单补丁',
  },
  {
    label: '李四（黑名单覆盖）',
    tenantCode: 'default',
    username: 'lisi',
    password: 'demo123',
    badges: ['Member', '黑名单主角'],
    desc: '虽是团队成员，但被单条 DENY 黑名单精准屏蔽查看「Q4 报价底价表」',
  },
  {
    label: '王五（默认对照组）',
    tenantCode: 'default',
    username: 'wangwu',
    password: 'demo123',
    badges: ['Member', '无特例'],
    desc: '纯默认成员权限：可见团队/公开文档，不可见私有文档，不可批量导出报表',
  },
  {
    label: '外部协作者',
    tenantCode: 'default',
    username: 'guest_ext',
    password: 'demo123',
    badges: ['Guest', '限时/过期分享'],
    desc: '拥有 1 份未过期的 7 天限时分享 + 1 份已过期失效的历史分享',
  },
  {
    label: 'Acme 租户管理员',
    tenantCode: 'acme',
    username: 'acme_admin',
    password: 'admin123',
    badges: ['Acme 租户', '多租户隔离'],
    desc: '独立租户资源与 ACL 隔离验证',
  },
];

export const CHECK_LAB_PRESETS: CheckLabPreset[] = [
  {
    id: 'zhangsan-whitelist-doc',
    title: '① 张三读 Alice 私有路线图（点对点白名单）',
    desc: '私有文档默认不可见，但命中 user_allow 白名单放行',
    expected: 'ALLOW',
    userId: 3,
    resourceType: 'doc',
    resourceId: 1,
    action: 'read',
  },
  {
    id: 'lisi-blacklist-team-doc',
    title: '② 李四读团队报价底价表（黑名单覆盖）',
    desc: '团队文档默认全员可读，但命中 user_deny 黑名单一票否决',
    expected: 'DENY',
    userId: 4,
    resourceType: 'doc',
    resourceId: 2,
    action: 'read',
  },
  {
    id: 'zhangsan-feature-whitelist',
    title: '③ 张三执行批量导出报表（个人白名单覆盖分组拒绝）',
    desc: 'group:member 默认被 deny，但 user_allow 优先级更高予以特例放行',
    expected: 'ALLOW',
    userId: 3,
    resourceType: 'feature',
    resourceId: 0,
    action: 'export',
  },
  {
    id: 'wangwu-feature-denied',
    title: '④ 王五执行批量导出报表（对照组被分组拒绝）',
    desc: '无个人白名单补丁，命中 group:member 的 DENY 条目',
    expected: 'DENY',
    userId: 5,
    resourceType: 'feature',
    resourceId: 0,
    action: 'export',
  },
  {
    id: 'guest-active-temp-share',
    title: '⑤ 外部访客读未过期 7 天限时分享',
    desc: 'expires_at 在未来，临时白名单有效放行',
    expected: 'ALLOW',
    userId: 6,
    resourceType: 'doc',
    resourceId: 1,
    action: 'read',
  },
  {
    id: 'guest-expired-share',
    title: '⑥ 外部访客读已过期融资备忘录分享',
    desc: 'expires_at 已过期 2 天，引擎跳过失效条目并返回默认拒绝',
    expected: 'DENY',
    userId: 6,
    resourceType: 'doc',
    resourceId: 3,
    action: 'read',
  },
];

export const SEED_USERS: Array<UserProfile & { tenant_code: string; password: string }> = [
  { id: 1, tenant_id: 1, tenant_code: 'default', username: 'admin', password: 'admin123', nickname: '空间管理员', email: 'admin@aurora.test', status: 1, base_role: 'admin' },
  { id: 2, tenant_id: 1, tenant_code: 'default', username: 'alice', password: 'demo123', nickname: '艾丽丝（文档所有者）', email: 'alice@aurora.test', status: 1, base_role: 'member' },
  { id: 3, tenant_id: 1, tenant_code: 'default', username: 'zhangsan', password: 'demo123', nickname: '张三（白名单特例）', email: 'zhangsan@aurora.test', status: 1, base_role: 'member' },
  { id: 4, tenant_id: 1, tenant_code: 'default', username: 'lisi', password: 'demo123', nickname: '李四（黑名单覆盖）', email: 'lisi@aurora.test', status: 1, base_role: 'member' },
  { id: 5, tenant_id: 1, tenant_code: 'default', username: 'wangwu', password: 'demo123', nickname: '王五（默认对照组）', email: 'wangwu@aurora.test', status: 1, base_role: 'member' },
  { id: 6, tenant_id: 1, tenant_code: 'default', username: 'guest_ext', password: 'demo123', nickname: '外部协作者（限时分享）', email: 'guest@partner.test', status: 1, base_role: 'guest' },
  { id: 7, tenant_id: 2, tenant_code: 'acme', username: 'acme_admin', password: 'admin123', nickname: 'Acme 空间管理员', email: 'admin@acme.test', status: 1, base_role: 'admin' },
];

export const SEED_RESOURCES: ResourceItem[] = [
  {
    id: 1, tenant_id: 1, title: '2026 核心产品路线图（私有文档）', folder: '产品规划', visibility: 'private',
    owner_id: 2, owner_name: '艾丽丝（文档所有者）',
    content: '私有文档默认仅所有者 Alice 可见；通过 ACL 白名单特例分享给张三（读+编辑）及外部访客（7天限时只读）。',
  },
  {
    id: 2, tenant_id: 1, title: 'Q4 客户报价与折扣底价表（团队文档）', folder: '商务报价', visibility: 'team',
    owner_id: 2, owner_name: '艾丽丝（文档所有者）',
    content: '团队可见文档默认所有 member 可读；但通过 ACL 黑名单覆盖，精准屏蔽李四读取此文档。',
  },
  {
    id: 3, tenant_id: 1, title: 'B 轮融资尽调保密备忘录（私有文档）', folder: '财务法务', visibility: 'private',
    owner_id: 2, owner_name: '艾丽丝（文档所有者）',
    content: '曾临时分享给外部协作者 guest_ext，但授权已过期 2 天，用于演示过期 ACL 自动失效。',
  },
  {
    id: 4, tenant_id: 1, title: '研发周报与代码评审规范（团队文档）', folder: '工程效率', visibility: 'team',
    owner_id: 3, owner_name: '张三（白名单特例）',
    content: '张三作为 Owner 拥有读/改/分享/删全权；团队成员默认可读；外部访客不可读。',
  },
  {
    id: 5, tenant_id: 1, title: '极光协作空间入职与安全指南（公开文档）', folder: '公共知识库', visibility: 'public',
    owner_id: 1, owner_name: '空间管理员',
    content: '公开资源：包含外部协作者在内的全员均可阅读。',
  },
  {
    id: 6, tenant_id: 1, title: '华东大客户定制需求池（私有文档）', folder: '客户成功', visibility: 'private',
    owner_id: 4, owner_name: '李四（黑名单覆盖）',
    content: '李四自己创建的私有文档（Owner 全权），并单向分享了只读权限给 Alice。',
  },
  {
    id: 7, tenant_id: 2, title: 'Acme 独立租户保密档案 #ACME-DOC-1', folder: 'Acme 空间', visibility: 'private',
    owner_id: 7, owner_name: 'Acme 空间管理员',
    content: '多租户隔离验证：default 租户的任何用户与 ACL 条目均不可见此资源。',
  },
];

export function buildSeedACLEntries(now = new Date()): ACLEntry[] {
  const in7Days = new Date(now.getTime() + 7 * 24 * 3600 * 1000).toISOString();
  const expired2DaysAgo = new Date(now.getTime() - 48 * 3600 * 1000).toISOString();

  return [
    {
      id: 1, tenant_id: 1, resource_type: 'doc', resource_id: 1, resource_name: '2026 核心产品路线图（私有文档）',
      principal_type: 'user', principal_id: '3', principal_name: '张三（白名单特例）',
      action: 'read', effect: 'allow', granted_by: 2, granted_by_name: '艾丽丝（文档所有者）',
      note: '点对点分享：邀请张三审阅私有路线图',
    },
    {
      id: 2, tenant_id: 1, resource_type: 'doc', resource_id: 1, resource_name: '2026 核心产品路线图（私有文档）',
      principal_type: 'user', principal_id: '3', principal_name: '张三（白名单特例）',
      action: 'edit', effect: 'allow', granted_by: 2, granted_by_name: '艾丽丝（文档所有者）',
      note: '点对点分享：允许张三协同补充技术里程碑',
    },
    {
      id: 3, tenant_id: 1, resource_type: 'doc', resource_id: 1, resource_name: '2026 核心产品路线图（私有文档）',
      principal_type: 'user', principal_id: '6', principal_name: '外部协作者（限时分享）',
      action: 'read', effect: 'allow', expires_at: in7Days, granted_by: 2, granted_by_name: '艾丽丝（文档所有者）',
      note: '7 天限时只读分享给外部顾问',
    },
    {
      id: 4, tenant_id: 1, resource_type: 'doc', resource_id: 2, resource_name: 'Q4 客户报价与折扣底价表（团队文档）',
      principal_type: 'user', principal_id: '4', principal_name: '李四（黑名单覆盖）',
      action: 'read', effect: 'deny', granted_by: 2, granted_by_name: '艾丽丝（文档所有者）',
      note: '黑名单覆盖：因利益回避禁止李四查看 Q4 报价底价',
    },
    {
      id: 5, tenant_id: 1, resource_type: 'doc', resource_id: 3, resource_name: 'B 轮融资尽调保密备忘录（私有文档）',
      principal_type: 'user', principal_id: '6', principal_name: '外部协作者（限时分享）',
      action: 'read', effect: 'allow', expires_at: expired2DaysAgo, granted_by: 2, granted_by_name: '艾丽丝（文档所有者）',
      note: '临时尽调查阅权限（已过期，自动失效）',
    },
    {
      id: 6, tenant_id: 1, resource_type: 'doc', resource_id: 6, resource_name: '华东大客户定制需求池（私有文档）',
      principal_type: 'user', principal_id: '2', principal_name: '艾丽丝（文档所有者）',
      action: 'read', effect: 'allow', granted_by: 4, granted_by_name: '李四（黑名单覆盖）',
      note: '反向点对点分享：同步华东客户需求给 Alice',
    },
    {
      id: 7, tenant_id: 1, resource_type: 'feature', resource_id: 0, resource_name: '全局功能：批量导出报表 (feature:export)',
      principal_type: 'group', principal_id: 'member', principal_name: '普通成员组 (group:member)',
      action: 'export', effect: 'deny', granted_by: 1, granted_by_name: '空间管理员',
      note: '默认策略：普通成员禁止批量导出全量报表',
    },
    {
      id: 8, tenant_id: 1, resource_type: 'feature', resource_id: 0, resource_name: '全局功能：批量导出报表 (feature:export)',
      principal_type: 'user', principal_id: '3', principal_name: '张三（白名单特例）',
      action: 'export', effect: 'allow', granted_by: 1, granted_by_name: '空间管理员',
      note: '特例白名单补丁：单独给张三开放批量导出报表权限',
    },
  ];
}
