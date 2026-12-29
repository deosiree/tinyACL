import { request } from './client';

export interface UserProfile {
  id: number;
  tenant_id: number;
  username: string;
  nickname: string;
  email: string;
  status: number;
  base_role: 'admin' | 'member' | 'guest';
}

export interface ACLEntry {
  id: number;
  tenant_id: number;
  resource_type: 'doc' | 'feature';
  resource_id: number;
  resource_name: string;
  principal_type: 'user' | 'group' | 'everyone';
  principal_id: string;
  principal_name: string;
  action: string;
  effect: 'allow' | 'deny';
  expires_at?: string | null;
  granted_by: number;
  granted_by_name: string;
  note: string;
}

export interface EntryTrace {
  entry_id: number;
  principal_type: string;
  principal_id: string;
  principal_name: string;
  action: string;
  effect: 'allow' | 'deny';
  expires_at?: string | null;
  expired: boolean;
  matched: boolean;
  note: string;
}

export interface ACLDecision {
  allowed: boolean;
  matched_layer:
    | 'user_deny'
    | 'user_allow'
    | 'owner'
    | 'group_deny'
    | 'group_allow'
    | 'visibility'
    | 'admin'
    | 'default_deny';
  matched_entry?: ACLEntry;
  reason: string;
  checked_entries: EntryTrace[];
}

export interface ResourceItem {
  id: number;
  tenant_id: number;
  title: string;
  folder: string;
  visibility: 'private' | 'team' | 'public';
  owner_id: number;
  owner_name: string;
  content: string;
}

export interface ResourceWithACL extends ResourceItem {
  readable: boolean;
  allowed_actions: string[];
  action_decisions: Record<string, ACLDecision>;
  entries: ACLEntry[];
}

export interface ResourcePayload {
  title: string;
  folder: string;
  visibility: 'private' | 'team' | 'public';
  content: string;
}

export interface CreateACLEntryPayload {
  resource_type: 'doc' | 'feature';
  resource_id: number;
  principal_type: 'user' | 'group' | 'everyone';
  principal_id: string;
  action: string;
  effect: 'allow' | 'deny';
  expires_at?: string | null;
  note: string;
}

export interface CheckLabPayload {
  user_id: number;
  resource_type: 'doc' | 'feature';
  resource_id: number;
  action: string;
}

export function fetchResourcesApi(includeDenied = false) {
  const qs = includeDenied ? '?include_denied=true' : '';
  return request<ResourceWithACL[]>(`/api/resources${qs}`);
}

export function createResourceApi(body: ResourcePayload) {
  return request<ResourceItem>('/api/resources', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateResourceApi(id: number, body: ResourcePayload) {
  return request<{ resource: ResourceItem; decision: ACLDecision }>(`/api/resources/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function deleteResourceApi(id: number) {
  return request<{ decision: ACLDecision }>(`/api/resources/${id}`, {
    method: 'DELETE',
  });
}

export function exportFeatureReportApi() {
  return request<{ exported_at: string; summary: string; decision: ACLDecision }>('/api/features/export', {
    method: 'POST',
  });
}

export function fetchACLEntriesApi(params?: { resource_type?: string; resource_id?: number }) {
  const sp = new URLSearchParams();
  if (params?.resource_type) sp.set('resource_type', params.resource_type);
  if (params?.resource_id !== undefined) sp.set('resource_id', String(params.resource_id));
  const qs = sp.toString() ? `?${sp.toString()}` : '';
  return request<ACLEntry[]>(`/api/acl/entries${qs}`);
}

export function createACLEntryApi(body: CreateACLEntryPayload) {
  return request<ACLEntry>('/api/acl/entries', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function deleteACLEntryApi(id: number) {
  return request<null>(`/api/acl/entries/${id}`, {
    method: 'DELETE',
  });
}

export function runACLCheckLabApi(body: CheckLabPayload) {
  return request<ACLDecision>('/api/acl/check', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function fetchUsersApi() {
  return request<UserProfile[]>('/api/users');
}

export function createUserApi(body: {
  username: string;
  password: string;
  nickname: string;
  email: string;
  base_role: string;
  status: number;
}) {
  return request<UserProfile>('/api/users', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateUserApi(
  id: number,
  body: { nickname: string; email: string; password?: string; base_role: string; status: number },
) {
  return request<UserProfile>(`/api/users/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function deleteUserApi(id: number) {
  return request<null>(`/api/users/${id}`, {
    method: 'DELETE',
  });
}
