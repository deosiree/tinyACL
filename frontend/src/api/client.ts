import type { ACLDecision } from './acl';
import { handleMockRequest, MockHttpError } from '../mocks/mockServer';

const TOKEN_KEY = 'tinyacl_access_token';
const MOCK_MODE_KEY = 'tinyacl_mock_mode';

export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
}

export class ApiError extends Error {
  status: number;
  decision?: ACLDecision;

  constructor(status: number, message: string, decision?: ACLDecision) {
    super(message);
    this.status = status;
    this.decision = decision;
  }
}

export function getAccessToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAccessToken(token: string | null) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function isMockModeEnabled(): boolean {
  const stored = localStorage.getItem(MOCK_MODE_KEY);
  if (stored === 'true') return true;
  if (stored === 'false') return false;
  return import.meta.env.VITE_ENABLE_MOCK === 'true';
}

export function setMockModeEnabled(enabled: boolean) {
  localStorage.setItem(MOCK_MODE_KEY, enabled ? 'true' : 'false');
}

export async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }

  const token = getAccessToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (isMockModeEnabled()) {
    try {
      return await handleMockRequest<T>(url, init, headers);
    } catch (err) {
      if (err instanceof MockHttpError) {
        if (err.status === 401) setAccessToken(null);
        throw new ApiError(err.status, err.message, err.decision);
      }
      throw err;
    }
  }

  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });

  const payload = (await res.json()) as ApiResponse<T>;
  if (!res.ok || payload.code !== 0) {
    if (res.status === 401) setAccessToken(null);
    const decision =
      payload.data && typeof payload.data === 'object' && 'decision' in payload.data
        ? (payload.data as { decision?: ACLDecision }).decision
        : undefined;
    throw new ApiError(res.status, payload.message || `HTTP ${res.status}`, decision);
  }
  return payload.data;
}
