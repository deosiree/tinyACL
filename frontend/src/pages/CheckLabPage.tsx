import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  fetchResourcesApi,
  fetchUsersApi,
  runACLCheckLabApi,
  type ACLDecision,
} from '../api/acl';
import { ACLDecisionBox } from '../components/ACLDecisionBox';
import { CHECK_LAB_PRESETS, type CheckLabPreset } from '../mocks/fixtures';

export function CheckLabPage() {
  const { data: users = [] } = useQuery({ queryKey: ['users'], queryFn: fetchUsersApi });
  const { data: resources = [] } = useQuery({
    queryKey: ['resources', true],
    queryFn: () => fetchResourcesApi(true),
  });

  const [userId, setUserId] = useState(3);
  const [resourceType, setResourceType] = useState<'doc' | 'feature'>('doc');
  const [resourceId, setResourceId] = useState(1);
  const [action, setAction] = useState('read');
  const [decision, setDecision] = useState<ACLDecision | null>(null);
  const [errMsg, setErrMsg] = useState('');

  const checkMut = useMutation({
    mutationFn: runACLCheckLabApi,
    onSuccess: (d) => {
      setDecision(d);
      setErrMsg('');
    },
    onError: (err) => setErrMsg(err instanceof Error ? err.message : '检查失败'),
  });

  const applyPreset = (p: CheckLabPreset) => {
    setUserId(p.userId);
    setResourceType(p.resourceType);
    setResourceId(p.resourceId);
    setAction(p.action);
    checkMut.mutate({
      user_id: p.userId,
      resource_type: p.resourceType,
      resource_id: p.resourceId,
      action: p.action,
    });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    checkMut.mutate({ user_id: userId, resource_type: resourceType, resource_id: resourceId, action });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1080 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 22 }}>ACL 决策实验室（Check Lab）</h1>
        <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
          任选「用户 × 具体文档/功能 × 动作」执行实时 ACL 判定，直观验证白名单特例、黑名单覆盖与过期失效逻辑。
        </div>
      </div>

      <div style={{ background: '#ffffff', padding: 14, borderRadius: 10, border: '1px solid #e2e8f0' }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>一键运行 6 个经典 ACL 验证场景：</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 8 }}>
          {CHECK_LAB_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p)}
              style={{ textAlign: 'left', padding: '9px 11px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#f8fafc', cursor: 'pointer' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ fontWeight: 600, fontSize: 12, color: '#0f172a' }}>{p.title}</span>
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    padding: '1px 6px',
                    borderRadius: 4,
                    background: p.expected === 'ALLOW' ? '#dcfce7' : '#fee2e2',
                    color: p.expected === 'ALLOW' ? '#166534' : '#991b1b',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  预期 {p.expected}
                </span>
              </div>
              <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>{p.desc}</div>
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        style={{
          background: '#ffffff',
          padding: 16,
          borderRadius: 10,
          border: '1px solid #e2e8f0',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: 12,
          alignItems: 'end',
        }}
      >
        <label style={{ fontSize: 12 }}>
          主体用户
          <select value={userId} onChange={(e) => setUserId(Number(e.target.value))} style={{ width: '100%', padding: '8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                #{u.id} {u.nickname} ({u.base_role})
              </option>
            ))}
          </select>
        </label>

        <label style={{ fontSize: 12 }}>
          目标类型
          <select
            value={resourceType}
            onChange={(e) => {
              const next = e.target.value as 'doc' | 'feature';
              setResourceType(next);
              if (next === 'feature') {
                setResourceId(0);
                setAction('export');
              } else {
                setResourceId(resources[0]?.id || 1);
                setAction('read');
              }
            }}
            style={{ width: '100%', padding: '8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}
          >
            <option value="doc">具体文档 (doc)</option>
            <option value="feature">功能特例补丁 (feature)</option>
          </select>
        </label>

        {resourceType === 'doc' ? (
          <label style={{ fontSize: 12 }}>
            具体文档
            <select value={resourceId} onChange={(e) => setResourceId(Number(e.target.value))} style={{ width: '100%', padding: '8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}>
              {resources.map((r) => (
                <option key={r.id} value={r.id}>
                  #{r.id} {r.title}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label style={{ fontSize: 12 }}>
            功能点
            <input value="批量导出报表 (feature#0)" disabled style={{ width: '100%', padding: '8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4, boxSizing: 'border-box' }} />
          </label>
        )}

        <label style={{ fontSize: 12 }}>
          操作动作
          <select value={action} onChange={(e) => setAction(e.target.value)} style={{ width: '100%', padding: '8px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}>
            {resourceType === 'doc' ? (
              <>
                <option value="read">read</option>
                <option value="edit">edit</option>
                <option value="share">share</option>
                <option value="delete">delete</option>
              </>
            ) : (
              <option value="export">export</option>
            )}
          </select>
        </label>

        <button
          type="submit"
          disabled={checkMut.isPending}
          style={{ padding: '9px 14px', borderRadius: 6, border: 'none', background: '#0f172a', color: '#fff', fontWeight: 600, cursor: 'pointer' }}
        >
          执行 ACL 检查
        </button>
      </form>

      {errMsg && <div style={{ color: '#dc2626', fontSize: 13 }}>{errMsg}</div>}
      {decision && <ACLDecisionBox title="ACL 决策实验室结果" decision={decision} />}
    </div>
  );
}
