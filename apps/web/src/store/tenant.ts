import { create } from 'zustand';
import { api } from '../api/client';
import type { Tenant } from '../types';

const KEY = 'nv_tenant';

// Der aktuell gewaehlte Mandant wird in localStorage gehalten, damit der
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
  load: () => Promise<void>;
  setCurrent: (id: number) => void;
  reset: () => void;
}

export const useTenant = create<TenantState>((set, get) => ({
  tenants: [],
  currentId: tenantStorage.get(),
  ready: false,
  async load() {
    const { data } = await api.get<Tenant[]>('/tenants');
    let cur = get().currentId;
    if (!data.find((t) => t.id === cur)) cur = data[0]?.id ?? null;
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
