import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { createUserApi, deleteUserApi, fetchUsersApi, updateUserApi, type UserProfile } from '../api/acl';
import { Can } from '../components/Can';
import { useAuthStore } from '../stores/auth';

const emptyForm = {
  username: '',
  password: '',
  nickname: '',
  email: '',
  base_role: 'member',
  status: 1,
};

export function UsersPage() {
  const queryClient = useQueryClient();
  const currentUser = useAuthStore((s) => s.user);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [errMsg, setErrMsg] = useState('');

  const { data: users = [], isLoading } = useQuery({ queryKey: ['users'], queryFn: fetchUsersApi });

  const createMut = useMutation({ mutationFn: createUserApi });
  const updateMut = useMutation({
    mutationFn: ({ id, body }: { id: number; body: Parameters<typeof updateUserApi>[1] }) => updateUserApi(id, body),
  });
  const deleteMut = useMutation({
    mutationFn: deleteUserApi,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['users'] }),
  });

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setErrMsg('');
    setModalOpen(true);
  };

  const openEdit = (u: UserProfile) => {
    setEditing(u);
    setForm({
      username: u.username,
      password: '',
      nickname: u.nickname,
      email: u.email,
      base_role: u.base_role,
      status: u.status,
    });
    setErrMsg('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrMsg('');
    try {
      if (editing) {
        await updateMut.mutateAsync({
          id: editing.id,
          body: {
            nickname: form.nickname,
            email: form.email,
            password: form.password || undefined,
            base_role: form.base_role,
            status: form.status,
          },
        });
      } else {
        await createMut.mutateAsync(form);
      }
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      setModalOpen(false);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : '保存失败');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>成员管理</h1>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
            成员仅需极简的基础分组（admin / member / guest），精细权限通过逐资源 ACL 分享与黑白名单控制。
          </div>
        </div>
        <Can adminOnly>
          <button
            type="button"
            onClick={openCreate}
            style={{ padding: '8px 14px', borderRadius: 6, border: 'none', background: '#0f172a', color: '#fff', fontSize: 13, cursor: 'pointer' }}
          >
            + 新增成员
          </button>
        </Can>
      </div>

      {isLoading ? (
        <div style={{ color: '#64748b', fontSize: 14 }}>加载中...</div>
      ) : (
        <div style={{ background: '#ffffff', borderRadius: 10, border: '1px solid #e2e8f0', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: '#f8fafc', textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                <th style={{ padding: '10px 14px' }}>ID</th>
                <th style={{ padding: '10px 14px' }}>用户名</th>
                <th style={{ padding: '10px 14px' }}>昵称</th>
                <th style={{ padding: '10px 14px' }}>邮箱</th>
                <th style={{ padding: '10px 14px' }}>基础分组</th>
                <th style={{ padding: '10px 14px' }}>状态</th>
                <th style={{ padding: '10px 14px' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '10px 14px' }}>{u.id}</td>
                  <td style={{ padding: '10px 14px', fontWeight: 600 }}>{u.username}</td>
                  <td style={{ padding: '10px 14px' }}>{u.nickname}</td>
                  <td style={{ padding: '10px 14px', color: '#64748b' }}>{u.email}</td>
                  <td style={{ padding: '10px 14px' }}><code>{u.base_role}</code></td>
                  <td style={{ padding: '10px 14px' }}>{u.status === 1 ? '启用' : '禁用'}</td>
                  <td style={{ padding: '10px 14px', display: 'flex', gap: 6 }}>
                    <Can adminOnly fallback={<span style={{ fontSize: 12, color: '#94a3b8' }}>仅管理员</span>}>
                      <button type="button" onClick={() => openEdit(u)} style={{ padding: '4px 10px', borderRadius: 4, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontSize: 12 }}>
                        编辑
                      </button>
                      <button
                        type="button"
                        disabled={currentUser?.id === u.id}
                        onClick={() => {
                          if (window.confirm(`确认删除「${u.username}」？`)) void deleteMut.mutateAsync(u.id);
                        }}
                        style={{
                          padding: '4px 10px',
                          borderRadius: 4,
                          border: '1px solid #fecaca',
                          background: '#fef2f2',
                          color: '#dc2626',
                          cursor: currentUser?.id === u.id ? 'not-allowed' : 'pointer',
                          opacity: currentUser?.id === u.id ? 0.5 : 1,
                          fontSize: 12,
                        }}
                      >
                        删除
                      </button>
                    </Can>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modalOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', display: 'grid', placeItems: 'center', zIndex: 50, padding: 16 }}>
          <form onSubmit={handleSubmit} style={{ width: 420, background: '#fff', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>{editing ? '编辑成员' : '新增成员'}</h2>
            <label style={{ fontSize: 13 }}>
              用户名
              <input value={form.username} disabled={Boolean(editing)} onChange={(e) => setForm({ ...form, username: e.target.value })} required style={{ width: '100%', padding: '8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4, boxSizing: 'border-box' }} />
            </label>
            <label style={{ fontSize: 13 }}>
              {editing ? '新密码（留空不改）' : '密码（>=6位）'}
              <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required={!editing} minLength={6} style={{ width: '100%', padding: '8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4, boxSizing: 'border-box' }} />
            </label>
            <label style={{ fontSize: 13 }}>
              昵称
              <input value={form.nickname} onChange={(e) => setForm({ ...form, nickname: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4, boxSizing: 'border-box' }} />
            </label>
            <label style={{ fontSize: 13 }}>
              邮箱
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4, boxSizing: 'border-box' }} />
            </label>
            <label style={{ fontSize: 13 }}>
              基础分组
              <select value={form.base_role} onChange={(e) => setForm({ ...form, base_role: e.target.value })} style={{ width: '100%', padding: '8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}>
                <option value="member">member（团队成员）</option>
                <option value="guest">guest（外部协作者）</option>
                <option value="admin">admin（空间管理员）</option>
              </select>
            </label>
            {errMsg && <div style={{ color: '#dc2626', fontSize: 12 }}>{errMsg}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => setModalOpen(false)} style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}>取消</button>
              <button type="submit" style={{ padding: '8px 14px', borderRadius: 6, border: 'none', background: '#0f172a', color: '#fff', cursor: 'pointer' }}>保存</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
