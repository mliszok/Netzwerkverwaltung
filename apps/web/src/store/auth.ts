import { create } from 'zustand';
import { api, refreshAccessToken, tokenStore } from '../api/client';
import { clearSessionFilters } from '../lib/usePersistentState';
import type { User } from '../types';

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  loadMe: () => Promise<void>;
}

export const useAuth = create<AuthState>((set) => ({
  user: null,
  loading: true,
  async login(email, password) {
    const { data } = await api.post('/auth/login', { email, password });
    tokenStore.set(data.accessToken);
    // Jeder neue Login startet mit Standard-Ansichten (alle Standorte, alles
    // eingeklappt, leere Suche); innerhalb der Session bleiben Filter erhalten.
    clearSessionFilters();
    set({ user: data.user });
  },
  async logout() {
    try {
      await api.post('/auth/logout');
    } catch {
      /* ignore */
    }
    tokenStore.clear();
    set({ user: null });
  },
  async loadMe() {
    if (!tokenStore.access) {
      const restored = await refreshAccessToken();
      if (!restored) {
        set({ user: null, loading: false });
        return;
      }
    }
    try {
      const { data } = await api.get('/users/me');
      set({ user: data, loading: false });
    } catch {
      tokenStore.clear();
      set({ user: null, loading: false });
    }
  },
}));
