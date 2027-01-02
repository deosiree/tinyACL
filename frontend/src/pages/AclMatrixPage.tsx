import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  createACLEntryApi,
  deleteACLEntryApi,
  fetchACLEntriesApi,
  fetchUsersApi,
} from '../api/acl';
import { Can } from '../components/Can';
import { useAuthStore } from '../stores/auth';

type FilterTab = 'all' | 'allow' | 'deny' | 'temp' | 'feature';

export function AclMatrixPage() {
  const queryClient = useQueryClient();
  const refreshMe = useAuthStore((s) => s.refreshMe);

  const [tab, setTab] = useState<FilterTab>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [principalType, setPrincipalType] = useState<'user' | 'group'>('user');
  const [principalId, setPrincipalId] = useState('5');
  const [effect, setEffect] = useState<'allow' | 'deny'>('allow');
  const [note, setNote] = useState('');
  const [errMsg, setErrMsg] = useState('');

  const { data: entries = [], isLoading } = useQuery({
    queryKey: ['acl-entries'],
    queryFn: () => fetchACLEntriesApi(),
  });

  const { data: users = [] } = useQuery({
    queryKey: ['users'],
    queryFn: fetchUsersApi,
  });

  const createMut = useMutation({ mutationFn: createACLEntryApi });
  const deleteMut = useMutation({ mutationFn: deleteACLEntryApi });

  const filtered = entries.filter((e) => {
    if (tab === 'allow') return e.effect === 'allow';
    if (tab === 'deny') return e.effect === 'deny';
    if (tab === 'temp') return Boolean(e.expires_at);
    if (tab === 'feature') return e.resource_type === 'feature';
    return true;
  });

  const handleAddFeaturePatch = async (e: FormEvent) => {
    e.preventDefault();
    setErrMsg('');
    try {
      await createMut.mutateAsync({
        resource_type: 'feature',
        resource_id: 0,
        principal_type: principalType,
        principal_id: principalId,
        action: 'export',
        effect,
        note: note || (effect === 'allow' ? '功能级白名单特例' : '功能级黑名单禁止'),
      });
      await queryClient.invalidateQueries({ queryKey: ['acl-entries'] });
      await refreshMe();
      setModalOpen(false);
      setNote('');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : '添加失败');
    }
  };

  const handleRevoke = async (id: number) => {
    if (!window.confirm(`确认撤销 ACL 条目 #${id} 吗？`)) return;
    try {
      await deleteMut.mutateAsync(id);
      await queryClient.invalidateQueries({ queryKey: ['acl-entries'] });
      await queryClient.invalidateQueries({ queryKey: ['resources'] });
      await refreshMe();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : '撤销失败');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>全局黑白名单授权表（ACL Audit）</h1>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
            集中审计所有点对点分享（ALLOW）、黑名单覆盖（DENY）、限时授权与功能级特例补丁。
          </div>
        </div>

        <Can adminOnly>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            style={{
              padding: '8px 14px',
              borderRadius: 6,
              border: 'none',
              background: '#0f172a',
              color: '#ffffff',
              fontSize: 13,
              cursor: 'pointer',
            }}
          >
            + 新增功能级黑白名单补丁
          </button>
        </Can>
      </div>

      {/* 过滤标签 */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {([
          ['all', `全部 (${entries.length})`],
          ['allow', '白名单 ALLOW'],
          ['deny', '黑名单 DENY'],
          ['temp', '限时授权'],
          ['feature', '功能级补丁'],
        ] as Array<[FilterTab, string]>).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            style={{
              padding: '6px 12px',
              borderRadius: 999,
              fontSize: 12,
              cursor: 'pointer',
              border: '1px solid #cbd5e1',
              background: tab === key ? '#0f172a' : '#ffffff',
              color: tab === key ? '#ffffff' : '#334155',
              fontWeight: tab === key ? 600 : 400,
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div style={{ color: '#64748b', fontSize: 14 }}>加载中...</div>
      ) : (
        <div style={{ background: '#ffffff', borderRadius: 10, border: '1px solid #e2e8f0', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: '#f8fafc', textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                <th style={{ padding: '10px 12px' }}>ID / 效果</th>
                <th style={{ padding: '10px 12px' }}>目标资源</th>
                <th style={{ padding: '10px 12px' }}>授权对象 (Principal)</th>
                <th style={{ padding: '10px 12px' }}>动作</th>
                <th style={{ padding: '10px 12px' }}>有效期</th>
                <th style={{ padding: '10px 12px' }}>理由 / 授权人</th>
                <th style={{ padding: '10px 12px' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((e) => {
                const expired = Boolean(e.expires_at && Date.now() > new Date(e.expires_at).getTime());
                return (
                  <tr key={e.id} style={{ borderBottom: '1px solid #f1f5f9', opacity: expired ? 0.6 : 1 }}>
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                      <span style={{ color: '#64748b', marginRight: 6 }}>#{e.id}</span>
                      <span
                        style={{
                          padding: '2px 7px',
                          borderRadius: 4,
                          fontSize: 11,
                          fontWeight: 700,
                          background: e.effect === 'deny' ? '#fee2e2' : '#dcfce7',
                          color: e.effect === 'deny' ? '#991b1b' : '#166534',
                        }}
                      >
                        {e.effect === 'deny' ? '黑名单 DENY' : '白名单 ALLOW'}
                      </span>
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      <div style={{ fontWeight: 600 }}>{e.resource_name}</div>
                      <code style={{ fontSize: 11, color: '#64748b' }}>
                        {e.resource_type}#{e.resource_id}
                      </code>
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      <div>{e.principal_name}</div>
                      <code style={{ fontSize: 11, color: '#64748b' }}>
                        {e.principal_type}:{e.principal_id}
                      </code>
                    </td>
                    <td style={{ padding: '10px 12px' }}><code>{e.action}</code></td>
                    <td style={{ padding: '10px 12px', fontSize: 12, whiteSpace: 'nowrap' }}>
                      {!e.expires_at ? (
                        <span style={{ color: '#475569' }}>永久有效</span>
                      ) : expired ? (
                        <span style={{ color: '#dc2626', fontWeight: 600 }}>已过期失效</span>
                      ) : (
                        <span style={{ color: '#b45309' }}>至 {new Date(e.expires_at).toLocaleDateString()}</span>
                      )}
                    </td>
                    <td style={{ padding: '10px 12px', fontSize: 12 }}>
                      <div>{e.note || '-'}</div>
                      <div style={{ fontSize: 11, color: '#94a3b8' }}>by {e.granted_by_name}</div>
                    </td>
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                      <button
                        type="button"
                        onClick={() => void handleRevoke(e.id)}
                        style={{ padding: '4px 9px', borderRadius: 4, border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626', cursor: 'pointer', fontSize: 12 }}
                      >
                        撤销
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {modalOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', display: 'grid', placeItems: 'center', zIndex: 50, padding: 16 }}>
          <form onSubmit={handleAddFeaturePatch} style={{ width: 440, background: '#fff', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>新增功能级黑白名单补丁（feature:export）</h2>
            <label style={{ fontSize: 13 }}>
              主体类型
              <select
                value={principalType}
                onChange={(e) => {
                  const next = e.target.value as 'user' | 'group';
                  setPrincipalType(next);
                  setPrincipalId(next === 'group' ? 'member' : String(users[0]?.id || 5));
                }}
                style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}
              >
                <option value="user">指定用户（个人特例）</option>
                <option value="group">用户分组</option>
              </select>
            </label>
            <label style={{ fontSize: 13 }}>
              目标主体
              {principalType === 'user' ? (
                <select value={principalId} onChange={(e) => setPrincipalId(e.target.value)} style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}>
                  {users.map((u) => (
                    <option key={u.id} value={String(u.id)}>
                      {u.nickname} ({u.username})
                    </option>
                  ))}
                </select>
              ) : (
                <select value={principalId} onChange={(e) => setPrincipalId(e.target.value)} style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}>
                  <option value="member">member</option>
                  <option value="guest">guest</option>
                </select>
              )}
            </label>
            <label style={{ fontSize: 13 }}>
              效果
              <select value={effect} onChange={(e) => setEffect(e.target.value as 'allow' | 'deny')} style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}>
                <option value="allow">ALLOW · 特例白名单放行</option>
                <option value="deny">DENY · 黑名单禁止</option>
              </select>
            </label>
            <label style={{ fontSize: 13 }}>
              说明
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="如：特例给王五开通导出权限" style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4, boxSizing: 'border-box' }} />
            </label>
            {errMsg && <div style={{ color: '#dc2626', fontSize: 12 }}>{errMsg}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => setModalOpen(false)} style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}>
                取消
              </button>
              <button type="submit" style={{ padding: '8px 14px', borderRadius: 6, border: 'none', background: '#0f172a', color: '#fff', cursor: 'pointer' }}>
                保存补丁
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
