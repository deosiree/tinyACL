import { useQueryClient } from '@tanstack/react-query';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/auth';

const ROLE_LABEL: Record<string, string> = {
  admin: '空间管理员 (admin)',
  member: '团队成员 (member)',
  guest: '外部协作者 (guest)',
};

const NAV_ITEMS = [
  { label: '工作台概览', to: '/dashboard', badge: '' },
  { label: '协作文档与分享', to: '/resources', badge: 'Share' },
  { label: '黑白名单授权表', to: '/acl', badge: 'ACL' },
  { label: 'ACL 决策实验室', to: '/check-lab', badge: 'Lab' },
  { label: '成员管理', to: '/users', badge: 'Users' },
];

export function AdminLayout() {
  const queryClient = useQueryClient();
  const { user, features, mockMode, logout } = useAuthStore();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    queryClient.clear();
    navigate('/login', { replace: true });
  };

  return (
    <div style={{ display: 'flex', minHeight: '100vh' }}>
      <aside
        style={{
          width: 232,
          flexShrink: 0,
          position: 'sticky',
          top: 0,
          height: '100vh',
          overflowY: 'auto',
          background: '#ffffff',
          borderRight: '1px solid #e2e8f0',
          padding: 12,
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        <div style={{ padding: '8px 12px 12px', borderBottom: '1px solid #f1f5f9', marginBottom: 6 }}>
          <div style={{ fontWeight: 700, fontSize: 17, color: '#0f172a' }}>tinyACL</div>
          <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
            资源分享与黑白名单底座 · {mockMode ? 'Mock' : 'API'}
          </div>
        </div>

        <nav style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              style={({ isActive }) => ({
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '9px 12px',
                borderRadius: 6,
                textDecoration: 'none',
                fontSize: 14,
                color: isActive ? '#0f172a' : '#334155',
                background: isActive ? '#e2e8f0' : 'transparent',
                fontWeight: isActive ? 600 : 400,
              })}
            >
              <span>{item.label}</span>
              {item.badge && (
                <span
                  style={{
                    fontSize: 10,
                    padding: '1px 6px',
                    borderRadius: 4,
                    background: '#f1f5f9',
                    color: '#475569',
                    fontWeight: 600,
                  }}
                >
                  {item.badge}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        {user && (
          <div
            style={{
              marginTop: 'auto',
              padding: 10,
              borderRadius: 8,
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              fontSize: 12,
              color: '#475569',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <div style={{ fontWeight: 600, color: '#0f172a' }}>当前身份</div>
            <div>账号：<code>{user.username}</code> (#{user.id})</div>
            <div>分组：{ROLE_LABEL[user.base_role] || user.base_role}</div>
            <div>
              报表导出特权：
              <strong style={{ color: features.export?.allowed ? '#15803d' : '#dc2626' }}>
                {features.export?.allowed ? '白名单已放行' : '无权'}
              </strong>
            </div>
          </div>
        )}
      </aside>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <header
          style={{
            minHeight: 54,
            background: '#ffffff',
            borderBottom: '1px solid #e2e8f0',
            padding: '8px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <span style={{ fontSize: 12, color: '#64748b' }}>
            解析优先级：<strong>用户黑名单 &gt; 用户白名单 &gt; Owner &gt; 分组黑白名单 &gt; 可见性 &gt; 管理员 &gt; 默认拒绝</strong>
          </span>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
            <span
              style={{
                fontSize: 11,
                padding: '2px 8px',
                borderRadius: 999,
                background: mockMode ? '#fef3c7' : '#e0f2fe',
                color: mockMode ? '#92400e' : '#0369a1',
                fontWeight: 600,
                whiteSpace: 'nowrap',
              }}
            >
              Tenant #{user?.tenant_id} · {mockMode ? 'Mock' : 'Live API'}
            </span>
            <span style={{ fontSize: 14, fontWeight: 500, whiteSpace: 'nowrap' }}>{user?.nickname}</span>
            <button
              type="button"
              onClick={handleLogout}
              style={{
                padding: '6px 12px',
                borderRadius: 6,
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                cursor: 'pointer',
                fontSize: 13,
                whiteSpace: 'nowrap',
              }}
            >
              切换账号
            </button>
          </div>
        </header>

        <main style={{ flex: 1, padding: 24, overflowX: 'auto' }}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
