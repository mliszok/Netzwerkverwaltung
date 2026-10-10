import { create } from 'zustand';
import { queryScope } from '../api/queryScope';
import { api, refreshAccessToken, tokenStore } from '../api/client';
import { clearSessionFilters } from '../lib/usePersistentState';
import type { User } from '../types';
import { clearOfflineRooms } from '../lib/offlineWalkthrough';

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string, otpCode?: string) => Promise<void>;
  logout: () => Promise<void>;
  loadMe: () => Promise<void>;
}

let restoring: Promise<void> | null = null;

export const useAuth = create<AuthState>((set) => ({
  user: null,
  loading: true,
  async login(email, password, otpCode) {
    const { data } = await api.post('/auth/login', { email, password, otpCode: otpCode || undefined });
    tokenStore.set(data.accessToken);
    // Jeder neue Login startet mit Standard-Ansichten (alle Standorte, alles
    // eingeklappt, leere Suche); innerhalb der Session bleiben Filter erhalten.
    clearSessionFilters();
    queryScope.user(data.user.id);
    set({ user: data.user });
  },
  async logout() {
    clearOfflineRooms();
    try {
      await api.post('/auth/logout');
    } catch {
      /* ignore */
    }
    tokenStore.clear();
    queryScope.user(null);
    set({ user: null });
  },
  async loadMe() {
    if (restoring) return restoring;
    const epoch = queryScope.epoch;
    restoring = (async () => {
    if (!tokenStore.access) {
      const restored = await refreshAccessToken();
      if (epoch !== queryScope.epoch) return;
      if (!restored) {
        set({ user: null, loading: false });
        return;
      }
    }
    try {
      const { data } = await api.get('/users/me');
      if (epoch !== queryScope.epoch) return;
      queryScope.user(data.id);
      set({ user: data, loading: false });
    } catch {
      if (epoch !== queryScope.epoch) return;
      tokenStore.clear();
      set({ user: null, loading: false });
    }
    })().finally(() => { restoring = null; });
    return restoring;
  },
}));
