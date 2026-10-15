import { create } from 'zustand';
import { queryScope } from '../api/queryScope';
import { api, refreshAccessToken, tokenStore, notifySessionChange } from '../api/client';
import { clearSessionFilters } from '../lib/usePersistentState';
import type { User } from '../types';
import { clearOfflineRooms } from '../lib/offlineWalkthrough';
import { isAxiosError, isCancel } from 'axios';

interface AuthState {
  user: User | null;
  loading: boolean;
  error: string | null;
  login: (email: string, password: string, otpCode?: string) => Promise<void>;
  logout: () => Promise<void>;
  endSession: () => void;
  loadMe: () => Promise<void>;
}

let restoring: Promise<void> | null = null;

export const useAuth = create<AuthState>((set, get) => ({
  user: null,
  loading: true,
  error: null,
  async login(email, password, otpCode) {
    const { data } = await api.post('/auth/login', { email, password, otpCode: otpCode || undefined });
    tokenStore.set(data.accessToken);
    // Jeder neue Login startet mit Standard-Ansichten (alle Standorte, alles
    // eingeklappt, leere Suche); innerhalb der Session bleiben Filter erhalten.
    clearSessionFilters();
    queryScope.user(data.user.id);
    set({ user: data.user, loading: false, error: null });
  },
  async logout() {
    try {
      await api.post('/auth/logout');
    } catch {
      /* ignore */
    }
    get().endSession();
  },
  endSession() {
    clearOfflineRooms(); tokenStore.clear(); queryScope.user(null);
    set({ user: null, loading: false, error: null }); notifySessionChange();
  },
  async loadMe() {
    if (restoring) return restoring;
    const epoch = queryScope.epoch;
    set({ loading: true, error: null });
    restoring = (async () => {
      try {
        if (!tokenStore.access) {
          const restored = await refreshAccessToken();
          if (epoch !== queryScope.epoch) return;
          if (!restored) {
            set({ user: null, loading: false });
            return;
          }
        }
        const { data } = await api.get('/users/me');
        if (epoch !== queryScope.epoch) return;
        queryScope.user(data.id);
        set({ user: data, loading: false });
      } catch (error) {
        if (epoch !== queryScope.epoch) return;
        if (isCancel(error)) return;
        if (isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0)) {
          tokenStore.clear();
          set({ user: null, loading: false });
        } else
          set({
            loading: false,
            error:
              'Die Sitzung konnte wegen eines Verbindungs- oder Serverfehlers nicht geladen werden. Bitte erneut versuchen.',
          });
      }
    })().finally(() => {
      restoring = null;
    });
    return restoring;
  },
}));
