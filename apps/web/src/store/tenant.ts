import { create } from 'zustand';
import { api } from '../api/client';
import type { Tenant } from '../types';

const KEY = 'nv_tenant';

// Der aktuell gewählte Mandant wird in localStorage gehalten, damit der
// Axios-Interceptor ihn ohne Store-Import als X-Tenant-Id-Header senden kann.
export const tenantStorage = {
  get(): number | null {
    const v = localStorage.getItem(KEY);
    return v ? Number(v) : null;
  },
  set(id: number | null) {
    if (id == null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(id));
  },
};

interface TenantState {
  tenants: Tenant[];
  currentId: number | null;
  ready: boolean;
  load: (preferred?: number | null) => Promise<void>;
  setCurrent: (id: number) => void;
  reset: () => void;
}

export const useTenant = create<TenantState>((set, get) => ({
  tenants: [],
  currentId: tenantStorage.get(),
  ready: false,
  // Auswahl-Priorität: Standard-Mandant des Benutzers -> zuletzt verwendeter
  // (localStorage) -> erster zugänglicher.
  async load(preferred) {
    const { data } = await api.get<Tenant[]>('/tenants');
    const has = (id: number | null | undefined) => id != null && data.some((t) => t.id === id);
    let cur: number | null = null;
    if (has(preferred)) cur = preferred!;
    else if (has(get().currentId)) cur = get().currentId;
    else cur = data[0]?.id ?? null;
    tenantStorage.set(cur);
    set({ tenants: data, currentId: cur, ready: true });
  },
  setCurrent(id) {
    tenantStorage.set(id);
    set({ currentId: id });
  },
  reset() {
    tenantStorage.set(null);
    set({ tenants: [], currentId: null, ready: false });
  },
}));

/** Der aktuell ausgewählte Mandant (oder null). */
export const useCurrentTenant = () =>
  useTenant((s) => s.tenants.find((t) => t.id === s.currentId) ?? null);
