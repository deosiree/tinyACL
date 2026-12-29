import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  createACLEntryApi,
  createResourceApi,
  deleteACLEntryApi,
  deleteResourceApi,
  fetchResourcesApi,
  fetchUsersApi,
  updateResourceApi,
  type ACLDecision,
  type ResourcePayload,
  type ResourceWithACL,
} from '../api/acl';
import { ApiError } from '../api/client';
import { ACLDecisionBox } from '../components/ACLDecisionBox';
import { Can } from '../components/Can';
import { useAuthStore } from '../stores/auth';

const VIS_STYLE: Record<string, { bg: string; color: string; label: string }> = {
  private: { bg: '#fee2e2', color: '#991b1b', label: '私有 (private)' },
  team: { bg: '#dbeafe', color: '#1e40af', label: '团队 (team)' },
  public: { bg: '#dcfce7', color: '#166534', label: '公开 (public)' },
};

const emptyDocForm: ResourcePayload = {
  title: '',
  folder: '通用空间',
  visibility: 'private',
  content: '',
};

export function ResourcesPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);

  const [includeDenied, setIncludeDenied] = useState(true);
  const [traceState, setTraceState] = useState<{ title: string; decision: ACLDecision } | null>(null);
  const [toast, setToast] = useState('');

  // 新建/编辑文档弹窗
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<ResourceWithACL | null>(null);
  const [docForm, setDocForm] = useState<ResourcePayload>(emptyDocForm);

  // 分享 / 黑白名单 ACL 弹窗
  const [shareDoc, setShareDoc] = useState<ResourceWithACL | null>(null);
  const [sharePrincipalType, setSharePrincipalType] = useState<'user' | 'group' | 'everyone'>('user');
  const [sharePrincipalId, setSharePrincipalId] = useState('3');
  const [shareAction, setShareAction] = useState('read');
  const [shareEffect, setShareEffect] = useState<'allow' | 'deny'>('allow');
  const [shareExpireHours, setShareExpireHours] = useState('0'); // 0=永久
  const [shareNote, setShareNote] = useState('');
  const [shareError, setShareError] = useState('');

  const { data: resources = [], isLoading, error } = useQuery({
    queryKey: ['resources', includeDenied],
    queryFn: () => fetchResourcesApi(includeDenied),
  });

  const { data: users = [] } = useQuery({
    queryKey: ['users'],
    queryFn: fetchUsersApi,
  });

  const createDocMut = useMutation({ mutationFn: createResourceApi });
  const updateDocMut = useMutation({
    mutationFn: ({ id, body }: { id: number; body: ResourcePayload }) => updateResourceApi(id, body),
  });
  const deleteDocMut = useMutation({ mutationFn: deleteResourceApi });
  const createAclMut = useMutation({ mutationFn: createACLEntryApi });
  const deleteAclMut = useMutation({ mutationFn: deleteACLEntryApi });

  const refreshAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ['resources'] });
    await queryClient.invalidateQueries({ queryKey: ['acl-entries'] });
  };

  const openCreateDoc = () => {
    setEditingDoc(null);
    setDocForm(emptyDocForm);
    setDocModalOpen(true);
  };

  const openEditDoc = (doc: ResourceWithACL) => {
    setEditingDoc(doc);
    setDocForm({
      title: doc.title,
      folder: doc.folder,
      visibility: doc.visibility,
      content: doc.content,
    });
    setDocModalOpen(true);
  };

  const openShareModal = (doc: ResourceWithACL) => {
    setShareDoc(doc);
    setSharePrincipalType('user');
    setSharePrincipalId(String(users[0]?.id || 3));
    setShareAction('read');
    setShareEffect('allow');
    setShareExpireHours('0');
    setShareNote('');
    setShareError('');
  };

  const handleSaveDoc = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (editingDoc) {
        const res = await updateDocMut.mutateAsync({ id: editingDoc.id, body: docForm });
        setTraceState({ title: `编辑文档「${editingDoc.title}」· ACL 放行`, decision: res.decision });
        setToast(`已更新文档「${res.resource.title}」`);
      } else {
        const created = await createDocMut.mutateAsync(docForm);
        setToast(`已新建文档「${created.title}」（你是 Owner，默认拥有全部权限）`);
      }
      await refreshAll();
      setDocModalOpen(false);
    } catch (err) {
      if (err instanceof ApiError && err.decision) {
        setTraceState({ title: '编辑文档被 ACL 拦截 (403)', decision: err.decision });
      }
      window.alert(err instanceof Error ? err.message : '保存失败');
    }
  };

  const handleDeleteDoc = async (doc: ResourceWithACL) => {
    if (!window.confirm(`确认删除文档「${doc.title}」及其全部 ACL 条目吗？`)) return;
    try {
      const res = await deleteDocMut.mutateAsync(doc.id);
      setTraceState({ title: `删除文档「${doc.title}」· ACL 放行`, decision: res.decision });
      setToast(`已删除文档「${doc.title}」`);
      await refreshAll();
    } catch (err) {
      if (err instanceof ApiError && err.decision) {
        setTraceState({ title: `删除「${doc.title}」被 ACL 拦截 (403)`, decision: err.decision });
      }
    }
  };

  const handleAddAcl = async (e: FormEvent) => {
    e.preventDefault();
    if (!shareDoc) return;
    setShareError('');

    let expiresAt: string | null = null;
    const hours = Number(shareExpireHours);
    if (hours > 0) {
      expiresAt = new Date(Date.now() + hours * 3600 * 1000).toISOString();
    }

    try {
      await createAclMut.mutateAsync({
        resource_type: 'doc',
        resource_id: shareDoc.id,
        principal_type: sharePrincipalType,
        principal_id: sharePrincipalType === 'everyone' ? '*' : sharePrincipalId,
        action: shareAction,
        effect: shareEffect,
        expires_at: expiresAt,
        note: shareNote || (shareEffect === 'deny' ? '黑名单覆盖' : '点对点白名单分享'),
      });
      await refreshAll();
      setShareNote('');
      setToast(`已为「${shareDoc.title}」添加 ${shareEffect.toUpperCase()} 授权条目`);
    } catch (err) {
      setShareError(err instanceof Error ? err.message : '添加失败');
    }
  };

  const handleRevokeAcl = async (entryId: number) => {
    try {
      await deleteAclMut.mutateAsync(entryId);
      await refreshAll();
      setToast(`已撤销 ACL #${entryId}`);
    } catch (err) {
      setShareError(err instanceof Error ? err.message : '撤销失败');
    }
  };

  const activeShareDoc = shareDoc ? resources.find((r) => r.id === shareDoc.id) || shareDoc : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>协作文档与点对点分享（逐资源 ACL）</h1>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
            每篇文档独立挂载 ACL 列表。Owner 或管理员点击「分享 / 黑白名单」可对单个用户开白名单、加黑名单或设限时过期。
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
            <input type="checkbox" checked={includeDenied} onChange={(e) => setIncludeDenied(e.target.checked)} />
            显示无权文档（查看拦截原因）
          </label>
          {user?.base_role !== 'guest' && (
            <button
              type="button"
              onClick={openCreateDoc}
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
              + 新建文档
            </button>
          )}
        </div>
      </div>

      {toast && (
        <div style={{ padding: '10px 14px', borderRadius: 8, background: '#f0fdf4', border: '1px solid #86efac', color: '#166534', fontSize: 13 }}>
          {toast}
        </div>
      )}

      {traceState && (
        <ACLDecisionBox title={traceState.title} decision={traceState.decision} onClose={() => setTraceState(null)} />
      )}

      {error && <div style={{ color: '#dc2626', fontSize: 14 }}>{error instanceof Error ? error.message : '加载失败'}</div>}

      {isLoading ? (
        <div style={{ color: '#64748b', fontSize: 14 }}>加载中...</div>
      ) : (
        <div style={{ background: '#ffffff', borderRadius: 10, border: '1px solid #e2e8f0', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: '#f8fafc', textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                <th style={{ padding: '10px 12px' }}>文档与内容</th>
                <th style={{ padding: '10px 12px' }}>基础可见性</th>
                <th style={{ padding: '10px 12px' }}>所有者 (Owner)</th>
                <th style={{ padding: '10px 12px' }}>挂载的 ACL 条目</th>
                <th style={{ padding: '10px 12px' }}>当前我的权限</th>
                <th style={{ padding: '10px 12px' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {resources.map((doc) => {
                const vis = VIS_STYLE[doc.visibility] || VIS_STYLE.private;
                return (
                  <tr key={doc.id} style={{ borderBottom: '1px solid #f1f5f9', opacity: doc.readable ? 1 : 0.78 }}>
                    <td style={{ padding: '10px 12px', maxWidth: 320 }}>
                      <div style={{ fontWeight: 600 }}>
                        {!doc.readable && <span style={{ color: '#dc2626', marginRight: 4 }}>[无权]</span>}
                        {doc.title}
                      </div>
                      <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>目录：{doc.folder} · ID #{doc.id}</div>
                      <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>{doc.content}</div>
                    </td>

                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                      <span style={{ padding: '2px 8px', borderRadius: 4, fontSize: 11, fontWeight: 600, background: vis.bg, color: vis.color }}>
                        {vis.label}
                      </span>
                    </td>

                    <td style={{ padding: '10px 12px', fontSize: 12, color: '#334155' }}>
                      {doc.owner_name}
                      {doc.owner_id === user?.id && (
                        <span style={{ marginLeft: 4, fontSize: 10, padding: '1px 5px', borderRadius: 4, background: '#e0f2fe', color: '#0369a1' }}>
                          我
                        </span>
                      )}
                    </td>

                    <td style={{ padding: '10px 12px', maxWidth: 240 }}>
                      {doc.entries.length === 0 ? (
                        <span style={{ fontSize: 12, color: '#94a3b8' }}>无特例条目（按默认可见性）</span>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {doc.entries.map((e) => {
                            const expired = Boolean(e.expires_at && Date.now() > new Date(e.expires_at).getTime());
                            return (
                              <div key={e.id} style={{ fontSize: 11, color: expired ? '#94a3b8' : '#334155' }}>
                                <span
                                  style={{
                                    padding: '0 5px',
                                    borderRadius: 3,
                                    fontWeight: 700,
                                    marginRight: 4,
                                    background: e.effect === 'deny' ? '#fee2e2' : '#dcfce7',
                                    color: e.effect === 'deny' ? '#991b1b' : '#166534',
                                  }}
                                >
                                  {e.effect.toUpperCase()}
                                </span>
                                {e.principal_name} · <code>{e.action}</code>
                                {e.expires_at && (
                                  <span style={{ color: expired ? '#dc2626' : '#b45309', marginLeft: 4 }}>
                                    {expired ? '[已过期]' : '[限时]'}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </td>

                    <td style={{ padding: '10px 12px' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {doc.allowed_actions.length > 0 ? (
                          doc.allowed_actions.map((act) => (
                            <span
                              key={act}
                              style={{ fontSize: 11, padding: '1px 6px', borderRadius: 4, background: '#dcfce7', color: '#166534', fontWeight: 600 }}
                            >
                              {act}
                            </span>
                          ))
                        ) : (
                          <button
                            type="button"
                            onClick={() => setTraceState({ title: `读取「${doc.title}」拦截详情`, decision: doc.action_decisions.read })}
                            style={{ fontSize: 11, padding: '2px 8px', borderRadius: 4, border: '1px solid #fecaca', background: '#fef2f2', color: '#991b1b', cursor: 'pointer' }}
                          >
                            被拒绝 · 看原因
                          </button>
                        )}
                      </div>
                    </td>

                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <Can actions={doc.allowed_actions} action="share">
                          <button
                            type="button"
                            onClick={() => openShareModal(doc)}
                            style={{ padding: '4px 9px', borderRadius: 4, border: '1px solid #0f172a', background: '#0f172a', color: '#fff', cursor: 'pointer', fontSize: 12 }}
                          >
                            分享 / 黑白名单
                          </button>
                        </Can>

                        <Can actions={doc.allowed_actions} action="edit">
                          <button
                            type="button"
                            onClick={() => openEditDoc(doc)}
                            style={{ padding: '4px 9px', borderRadius: 4, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontSize: 12 }}
                          >
                            编辑
                          </button>
                        </Can>

                        <Can actions={doc.allowed_actions} action="delete">
                          <button
                            type="button"
                            onClick={() => void handleDeleteDoc(doc)}
                            style={{ padding: '4px 9px', borderRadius: 4, border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626', cursor: 'pointer', fontSize: 12 }}
                          >
                            删除
                          </button>
                        </Can>

                        <button
                          type="button"
                          onClick={() => setTraceState({ title: `「${doc.title}」read 权限溯源`, decision: doc.action_decisions.read })}
                          style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid #e2e8f0', background: '#fff', color: '#64748b', cursor: 'pointer', fontSize: 11 }}
                        >
                          溯源
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* 分享与黑白名单管理弹窗 */}
      {activeShareDoc && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 50,
            padding: 16,
            overflowY: 'auto',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 640,
              background: '#ffffff',
              borderRadius: 12,
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 18 }}>分享与 ACL 黑白名单：{activeShareDoc.title}</h2>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                  可针对特定用户添加白名单分享（ALLOW）、黑名单屏蔽（DENY）或设置限时过期时间。
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShareDoc(null)}
                style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}
              >
                关闭
              </button>
            </div>

            {/* 已有 ACL 列表 */}
            <div style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 12, background: '#f8fafc' }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>当前已挂载的 ACL 条目（{activeShareDoc.entries.length}）</div>
              {activeShareDoc.entries.length === 0 ? (
                <div style={{ fontSize: 12, color: '#64748b' }}>暂无自定义 ACL 条目。</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {activeShareDoc.entries.map((e) => {
                    const expired = Boolean(e.expires_at && Date.now() > new Date(e.expires_at).getTime());
                    return (
                      <div
                        key={e.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 8,
                          background: '#ffffff',
                          padding: '7px 10px',
                          borderRadius: 6,
                          border: '1px solid #e2e8f0',
                          fontSize: 12,
                        }}
                      >
                        <div>
                          <span
                            style={{
                              padding: '1px 6px',
                              borderRadius: 4,
                              fontWeight: 700,
                              marginRight: 6,
                              background: e.effect === 'deny' ? '#fee2e2' : '#dcfce7',
                              color: e.effect === 'deny' ? '#991b1b' : '#166534',
                            }}
                          >
                            {e.effect === 'deny' ? '黑名单 DENY' : '白名单 ALLOW'}
                          </span>
                          <strong>{e.principal_name}</strong> · <code>{e.action}</code>
                          {e.expires_at && (
                            <span style={{ marginLeft: 6, color: expired ? '#dc2626' : '#b45309' }}>
                              ({expired ? '已过期' : `有效期至 ${new Date(e.expires_at).toLocaleString()}`})
                            </span>
                          )}
                          {e.note && <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{e.note}</div>}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRevokeAcl(e.id)}
                          style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626', cursor: 'pointer', fontSize: 11, whiteSpace: 'nowrap' }}
                        >
                          撤销
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 新增 ACL 条目表单 */}
            <form onSubmit={handleAddAcl} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>新增授权 / 黑名单覆盖条目</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <label style={{ fontSize: 12 }}>
                  授权对象类型
                  <select
                    value={sharePrincipalType}
                    onChange={(e) => {
                      const next = e.target.value as 'user' | 'group' | 'everyone';
                      setSharePrincipalType(next);
                      if (next === 'group') setSharePrincipalId('member');
                      else if (next === 'everyone') setSharePrincipalId('*');
                      else setSharePrincipalId(String(users[0]?.id || 3));
                    }}
                    style={{ width: '100%', padding: '7px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}
                  >
                    <option value="user">指定用户 (user)</option>
                    <option value="group">用户分组 (group)</option>
                    <option value="everyone">全员 (everyone)</option>
                  </select>
                </label>

                <label style={{ fontSize: 12 }}>
                  目标主体
                  {sharePrincipalType === 'user' ? (
                    <select
                      value={sharePrincipalId}
                      onChange={(e) => setSharePrincipalId(e.target.value)}
                      style={{ width: '100%', padding: '7px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}
                    >
                      {users.map((u) => (
                        <option key={u.id} value={String(u.id)}>
                          {u.nickname} ({u.username})
                        </option>
                      ))}
                    </select>
                  ) : sharePrincipalType === 'group' ? (
                    <select
                      value={sharePrincipalId}
                      onChange={(e) => setSharePrincipalId(e.target.value)}
                      style={{ width: '100%', padding: '7px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}
                    >
                      <option value="member">member（普通成员）</option>
                      <option value="guest">guest（外部协作者）</option>
                    </select>
                  ) : (
                    <input value="*" disabled style={{ width: '100%', padding: '7px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4, boxSizing: 'border-box' }} />
                  )}
                </label>

                <label style={{ fontSize: 12 }}>
                  效果（白名单 / 黑名单）
                  <select
                    value={shareEffect}
                    onChange={(e) => setShareEffect(e.target.value as 'allow' | 'deny')}
                    style={{ width: '100%', padding: '7px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}
                  >
                    <option value="allow">ALLOW · 白名单放行</option>
                    <option value="deny">DENY · 黑名单覆盖拒绝</option>
                  </select>
                </label>

                <label style={{ fontSize: 12 }}>
                  动作 (action)
                  <select
                    value={shareAction}
                    onChange={(e) => setShareAction(e.target.value)}
                    style={{ width: '100%', padding: '7px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}
                  >
                    <option value="read">read（阅读）</option>
                    <option value="edit">edit（编辑）</option>
                    <option value="share">share（再分享）</option>
                    <option value="delete">delete（删除）</option>
                    <option value="*">*（全部动作）</option>
                  </select>
                </label>

                <label style={{ fontSize: 12 }}>
                  有效期
                  <select
                    value={shareExpireHours}
                    onChange={(e) => setShareExpireHours(e.target.value)}
                    style={{ width: '100%', padding: '7px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}
                  >
                    <option value="0">永久有效</option>
                    <option value="24">24 小时（限时分享）</option>
                    <option value="168">7 天（限时分享）</option>
                  </select>
                </label>

                <label style={{ fontSize: 12 }}>
                  备注理由
                  <input
                    value={shareNote}
                    onChange={(e) => setShareNote(e.target.value)}
                    placeholder="如：临时分享给张三审阅"
                    style={{ width: '100%', padding: '7px 8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4, boxSizing: 'border-box' }}
                  />
                </label>
              </div>

              {shareError && <div style={{ color: '#dc2626', fontSize: 12 }}>{shareError}</div>}

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="submit"
                  disabled={createAclMut.isPending}
                  style={{
                    padding: '8px 14px',
                    borderRadius: 6,
                    border: 'none',
                    background: shareEffect === 'deny' ? '#dc2626' : '#0f172a',
                    color: '#ffffff',
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {shareEffect === 'deny' ? '加入黑名单 (DENY)' : '确认分享 (ALLOW)'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 新建 / 编辑文档弹窗 */}
      {docModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 50,
            padding: 16,
          }}
        >
          <form
            onSubmit={handleSaveDoc}
            style={{ width: 460, background: '#ffffff', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}
          >
            <h2 style={{ margin: 0, fontSize: 18 }}>{editingDoc ? '编辑文档' : '新建协作文档'}</h2>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              文档标题
              <input
                value={docForm.title}
                onChange={(e) => setDocForm({ ...docForm, title: e.target.value })}
                required
                style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
              />
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                所属目录
                <input
                  value={docForm.folder}
                  onChange={(e) => setDocForm({ ...docForm, folder: e.target.value })}
                  style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                基础可见性
                <select
                  value={docForm.visibility}
                  onChange={(e) => setDocForm({ ...docForm, visibility: e.target.value as ResourcePayload['visibility'] })}
                  style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                >
                  <option value="private">private（仅 Owner 与白名单）</option>
                  <option value="team">team（团队成员默认可读）</option>
                  <option value="public">public（全员含访客可读）</option>
                </select>
              </label>
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              文档内容
              <textarea
                rows={3}
                value={docForm.content}
                onChange={(e) => setDocForm({ ...docForm, content: e.target.value })}
                style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontFamily: 'inherit' }}
              />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => setDocModalOpen(false)} style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}>
                取消
              </button>
              <button type="submit" style={{ padding: '8px 14px', borderRadius: 6, border: 'none', background: '#0f172a', color: '#fff', cursor: 'pointer' }}>
                保存
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
