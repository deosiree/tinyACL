import type { ACLDecision } from '../api/acl';

const LAYER_LABELS: Record<ACLDecision['matched_layer'], string> = {
  user_deny: '① 用户黑名单覆盖 (user_deny)',
  user_allow: '② 用户白名单 / 点对点分享 (user_allow)',
  owner: '③ 资源所有者 (owner)',
  group_deny: '④ 分组黑名单 (group_deny)',
  group_allow: '⑤ 分组白名单 (group_allow)',
  visibility: '⑥ 资源可见性基线 (visibility)',
  admin: '⑦ 空间管理员兜底 (admin)',
  default_deny: '⑧ 默认拒绝 (default_deny)',
};

export function ACLDecisionBox({
  title = 'ACL 裁决追踪',
  decision,
  onClose,
}: {
  title?: string;
  decision: ACLDecision;
  onClose?: () => void;
}) {
  const isAllow = decision.allowed;

  return (
    <div
      style={{
        background: '#ffffff',
        border: `1px solid ${isAllow ? '#86efac' : '#fca5a5'}`,
        borderRadius: 10,
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 15 }}>{title}</strong>
          <span
            style={{
              padding: '2px 10px',
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 700,
              background: isAllow ? '#dcfce7' : '#fee2e2',
              color: isAllow ? '#166534' : '#991b1b',
              whiteSpace: 'nowrap',
            }}
          >
            {isAllow ? 'ALLOW · 放行' : 'DENY · 拒绝'}
          </span>
          <span
            style={{
              padding: '2px 8px',
              borderRadius: 4,
              fontSize: 11,
              background: '#f1f5f9',
              color: '#334155',
              fontWeight: 600,
            }}
          >
            命中层级：{LAYER_LABELS[decision.matched_layer]}
          </span>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '4px 10px',
              fontSize: 12,
              borderRadius: 6,
              border: '1px solid #cbd5e1',
              background: '#fff',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            关闭
          </button>
        )}
      </div>

      <div style={{ fontSize: 13, color: '#334155', background: '#f8fafc', padding: '8px 12px', borderRadius: 6 }}>
        <strong>裁决说明：</strong>
        {decision.reason}
      </div>

      {decision.checked_entries.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: '#64748b' }}>命中的相关 ACL 条目明细：</div>
          {decision.checked_entries.map((e) => (
            <div
              key={e.entry_id}
              style={{
                fontSize: 12,
                padding: '7px 10px',
                borderRadius: 6,
                border: '1px solid #e2e8f0',
                background: e.expired ? '#f8fafc' : e.effect === 'deny' ? '#fef2f2' : '#f0fdf4',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <span
                  style={{
                    padding: '1px 6px',
                    borderRadius: 4,
                    fontSize: 11,
                    fontWeight: 700,
                    marginRight: 6,
                    background: e.effect === 'deny' ? '#fee2e2' : '#dcfce7',
                    color: e.effect === 'deny' ? '#991b1b' : '#166534',
                  }}
                >
                  {e.effect.toUpperCase()}
                </span>
                <strong>
                  ACL #{e.entry_id} · {e.principal_name} ({e.principal_type}:{e.principal_id})
                </strong>{' '}
                · action=<code>{e.action}</code>
                {e.note && <span style={{ color: '#64748b' }}> · {e.note}</span>}
              </div>
              <span style={{ fontSize: 11, fontWeight: 600, color: e.expired ? '#b45309' : '#15803d', whiteSpace: 'nowrap' }}>
                {e.expired ? '已过期（自动跳过）' : '生效中'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
