import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { DEMO_ACCOUNTS } from '../mocks/fixtures';
import { useAuthStore } from '../stores/auth';

export function LoginPage() {
  const { login, mockMode, toggleMockMode } = useAuthStore();
  const navigate = useNavigate();

  const [tenantCode, setTenantCode] = useState('default');
  const [username, setUsername] = useState('zhangsan');
  const [password, setPassword] = useState('demo123');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(tenantCode.trim(), username.trim(), password);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <div
        style={{
          width: '100%',
          maxWidth: 880,
          display: 'grid',
          gridTemplateColumns: 'minmax(300px, 360px) 1fr',
          gap: 20,
          alignItems: 'start',
        }}
      >
        <form
          onSubmit={handleSubmit}
          style={{
            background: '#ffffff',
            padding: 24,
            borderRadius: 12,
            border: '1px solid #e2e8f0',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 22 }}>登录 tinyACL</h2>
            <p style={{ margin: '6px 0 0', fontSize: 12, color: '#64748b', lineHeight: 1.5 }}>
              逐资源点对点分享、白名单特例补丁、黑名单覆盖与限时分享过期控制的极简 ACL 模板底座。
            </p>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '8px 10px',
              borderRadius: 8,
              background: mockMode ? '#fffbeb' : '#f8fafc',
              border: `1px solid ${mockMode ? '#fde68a' : '#e2e8f0'}`,
              fontSize: 12,
            }}
          >
            <span>
              数据源：<strong>{mockMode ? '本地 Mock 引擎' : 'Go 后端 API'}</strong>
            </span>
            <button
              type="button"
              onClick={() => toggleMockMode(!mockMode)}
              style={{
                padding: '3px 8px',
                fontSize: 11,
                borderRadius: 4,
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              切换为{mockMode ? '后端 API' : '本地 Mock'}
            </button>
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
            租户编码
            <input
              value={tenantCode}
              onChange={(e) => setTenantCode(e.target.value)}
              required
              style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
            用户名
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
            密码
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
            />
          </label>

          {error && <div style={{ color: '#dc2626', fontSize: 13 }}>{error}</div>}

          <button
            type="submit"
            disabled={loading}
            style={{
              padding: '10px 12px',
              borderRadius: 6,
              border: 'none',
              background: '#0f172a',
              color: '#ffffff',
              fontWeight: 600,
              cursor: loading ? 'not-allowed' : 'pointer',
            }}
          >
            {loading ? '登录中...' : '登录'}
          </button>
        </form>

        <div
          style={{
            background: '#ffffff',
            padding: 20,
            borderRadius: 12,
            border: '1px solid #e2e8f0',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>种子演示账号（一键切换体验白名单/黑名单/限时分享）</div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
              同为普通成员的「张三 / 李四 / 王五」，在 ACL 特例补丁下呈现完全不同的实例级权限。
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 }}>
            {DEMO_ACCOUNTS.map((acc) => {
              const selected = tenantCode === acc.tenantCode && username === acc.username;
              return (
                <button
                  key={`${acc.tenantCode}-${acc.username}`}
                  type="button"
                  onClick={() => {
                    setTenantCode(acc.tenantCode);
                    setUsername(acc.username);
                    setPassword(acc.password);
                    setError('');
                  }}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: `1px solid ${selected ? '#0f172a' : '#e2e8f0'}`,
                    background: selected ? '#f1f5f9' : '#f8fafc',
                    cursor: 'pointer',
                    textAlign: 'left',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                    <span style={{ fontWeight: 600, fontSize: 13, color: '#0f172a' }}>{acc.label}</span>
                    <code style={{ fontSize: 11, color: '#64748b' }}>{acc.username}</code>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {acc.badges.map((b) => (
                      <span
                        key={b}
                        style={{
                          fontSize: 10,
                          padding: '1px 6px',
                          borderRadius: 4,
                          background: '#e2e8f0',
                          color: '#334155',
                          fontWeight: 500,
                        }}
                      >
                        {b}
                      </span>
                    ))}
                  </div>
                  <div style={{ fontSize: 11, color: '#64748b', lineHeight: 1.4 }}>{acc.desc}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
