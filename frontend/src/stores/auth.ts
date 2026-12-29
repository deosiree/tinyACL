import { create } from 'zustand';
import type { ACLDecision, UserProfile } from '../api/acl';
import { fetchMeApi, loginApi, logoutApi } from '../api/auth';
import { isMockModeEnabled, setAccessToken, setMockModeEnabled } from '../api/client';

interface AuthState {
  user: UserProfile | null;
  features: Record<string, ACLDecision>;
  ready: boolean;
  mockMode: boolean;
  bootstrap: () => Promise<void>;
  refreshMe: () => Promise<void>;
  login: (tenantCode: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  toggleMockMode: (enabled: boolean) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  features: {},
  ready: false,
  mockMode: isMockModeEnabled(),

  bootstrap: async () => {
    try {
      const me = await fetchMeApi();
      set({ user: me.user, features: me.features || {}, ready: true });
    } catch {
      set({ user: null, features: {}, ready: true });
    }
  },

  refreshMe: async () => {
    try {
      const me = await fetchMeApi();
      set({ user: me.user, features: me.features || {} });
    } catch {
      // ignore transient error
    }
  },

  login: async (tenantCode, username, password) => {
    const res = await loginApi({ tenant_code: tenantCode, username, password });
    if (res.credential.auth_mode === 'jwt' && res.credential.access_token) {
      setAccessToken(res.credential.access_token);
    } else {
      setAccessToken(null);
    }
    set({ user: res.user, features: res.features || {}, ready: true });
  },

  logout: async () => {
    try {
      await logoutApi();
    } finally {
      setAccessToken(null);
      set({ user: null, features: {} });
    }
  },

  toggleMockMode: (enabled) => {
    setMockModeEnabled(enabled);
    setAccessToken(null);
    set({ mockMode: enabled, user: null, features: {} });
  },
}));
