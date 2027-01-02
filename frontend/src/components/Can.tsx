import type { ReactNode } from 'react';
import { useAuthStore } from '../stores/auth';

interface CanProps {
  /** 单条资源实例的 ACL 允许动作集合（来自 allowed_actions） */
  actions?: string[];
  action?: string;
  /** 功能级特例补丁检查（如 feature="export"） */
  feature?: string;
  /** 仅管理员可见 */
  adminOnly?: boolean;
  fallback?: ReactNode;
  children: ReactNode;
}

export function Can({ actions, action, feature, adminOnly, fallback = null, children }: CanProps) {
  const user = useAuthStore((s) => s.user);
  const features = useAuthStore((s) => s.features);

  if (adminOnly && user?.base_role !== 'admin') {
    return <>{fallback}</>;
  }
  if (feature && !features[feature]?.allowed) {
    return <>{fallback}</>;
  }
  if (actions && action && !actions.includes(action)) {
    return <>{fallback}</>;
  }
  return <>{children}</>;
}
