import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { exportFeatureReportApi, type ACLDecision } from '../api/acl';
import { ApiError } from '../api/client';
import { ACLDecisionBox } from '../components/ACLDecisionBox';
import { useAuthStore } from '../stores/auth';

export function DashboardPage() {
  const { user, features } = useAuthStore();
  const [trace, setTrace] = useState<{ title: string; decision: ACLDecision } | null>(null);
  const [exportMsg, setExportMsg] = useState('');

  const exportMutation = useMutation({
    mutationFn: exportFeatureReportApi,
    onSuccess: (res) => {
      setExportMsg(`${res.summary}（${res.exported_at}）`);
      setTrace({ title: '功能级特例补丁验证：批量导出报表 · 放行', decision: res.decision });
    },
    onError: (err) => {
      setExportMsg('');
      if (err instanceof ApiError && err.decision) {
        setTrace({ title: '功能级特例补丁验证：批量导出报表 · 拦截 (403)', decision: err.decision });
      }
    },
  });

  const exportAllowed = Boolean(features.export?.allowed);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 1040 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 22 }}>ACL 权限工作台</h1>
        <p style={{ margin: '6px 0 0', fontSize: 13, color: '#64748b' }}>
          面向「把某条具体数据分享给某个人」与「白名单/黑名单精准覆盖」的极简访问控制列表底座。
        </p>
      </div>

      {/* ACL 定位对比卡片 */}
      <div
        style={{
          background: '#0f172a',
          color: '#f8fafc',
          padding: 18,
          borderRadius: 10,
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 14,
        }}
      >
        <div>
          <div style={{ fontSize: 12, color: '#94a3b8' }}>什么时候用 tinyACL？</div>
          <div style={{ fontSize: 19, fontWeight: 700, marginTop: 4 }}>实例级分享 + 黑白名单补丁</div>
          <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 4 }}>
            RBAC 管「一类人能不能进菜单」，ABAC 管「按属性公式动态算」，而 ACL 专治「把文档 #1 单独分享给张三」或「团队文档里精准拉黑李四」。
          </div>
        </div>
        <div>
          <div style={{ fontSize: 12, color: '#34d399' }}>8 层确定性裁决优先级</div>
          <div style={{ fontSize: 13, color: '#e2e8f0', marginTop: 6, lineHeight: 1.7 }}>
            ① 用户黑名单 <code>user_deny</code> &gt; ② 用户白名单 <code>user_allow</code> &gt; ③ 所有者 <code>owner</code> &gt; ④ 分组黑名单 &gt; ⑤ 分组白名单 &gt; ⑥ 可见性 &gt; ⑦ 管理员 &gt; ⑧ 默认拒绝
          </div>
        </div>
      </div>

      {/* 功能级白名单/黑名单补丁交互卡 */}
      <div style={{ background: '#ffffff', padding: 16, borderRadius: 10, border: '1px solid #e2e8f0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 15 }}>功能级白名单特例演示：批量导出全量报表（feature:export）</h3>
            <p style={{ margin: '6px 0 0', fontSize: 13, color: '#64748b' }}>
              默认 ACL 禁止 <code>group:member</code> 批量导出，但管理员单独给「张三」开了一条 <code>user_allow</code> 白名单补丁。
              当前账号（<strong>{user?.nickname}</strong>）状态：
              <strong style={{ color: exportAllowed ? '#15803d' : '#dc2626', marginLeft: 4 }}>
                {exportAllowed ? '允许导出' : '禁止导出'}
              </strong>
            </p>
          </div>

          <button
            type="button"
            onClick={() => exportMutation.mutate()}
            disabled={exportMutation.isPending}
            style={{
              padding: '8px 14px',
              borderRadius: 6,
              border: 'none',
              background: exportAllowed ? '#15803d' : '#475569',
              color: '#ffffff',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {exportAllowed ? '点击导出报表（放行）' : '试探导出报表（触发 403 溯源）'}
          </button>
        </div>

        {exportMsg && (
          <div style={{ marginTop: 10, fontSize: 13, color: '#166534', background: '#f0fdf4', padding: '8px 12px', borderRadius: 6 }}>
            {exportMsg}
          </div>
        )}
      </div>

      {trace && <ACLDecisionBox title={trace.title} decision={trace.decision} onClose={() => setTrace(null)} />}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <Link
          to="/resources"
          style={{
            padding: '9px 14px',
            borderRadius: 6,
            background: '#0f172a',
            color: '#ffffff',
            textDecoration: 'none',
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          前往协作文档与点对点分享
        </Link>
        <Link
          to="/acl"
          style={{
            padding: '9px 14px',
            borderRadius: 6,
            border: '1px solid #cbd5e1',
            color: '#0f172a',
            textDecoration: 'none',
            fontSize: 13,
          }}
        >
          查看全局黑白名单授权表
        </Link>
        <Link
          to="/check-lab"
          style={{
            padding: '9px 14px',
            borderRadius: 6,
            border: '1px solid #cbd5e1',
            color: '#0f172a',
            textDecoration: 'none',
            fontSize: 13,
          }}
        >
          打开 ACL 决策实验室
        </Link>
      </div>
    </div>
  );
}
