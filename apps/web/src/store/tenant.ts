import { create } from 'zustand';
import { queryScope } from '../api/queryScope';
import { errorMessage } from '../lib/format';
import { api } from '../api/client';
import type { Tenant } from '../types';

const KEY = 'nv_tenant';

// Sitzungsauswahl pro Tab. Storage ist lediglich eine optionale Reload-Hilfe.
let selectedId: number | null = (() => {
  try {
    const value = Number(sessionStorage.getItem(KEY));
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  } catch { return null; }
})();
export const tenantStorage = {
  get(): number | null {
    return selectedId;
  },
  set(id: number | null) {
    selectedId = id;
    try {
      if (id == null) sessionStorage.removeItem(KEY);
      else sessionStorage.setItem(KEY, String(id));
    } catch { /* Die Sitzungsauswahl funktioniert auch ohne Storage. */ }
  },
};

interface TenantState {
  tenants: Tenant[];
  currentId: number | null;
  ready: boolean;
  error: string | null;
  load: (preferred?: number | null) => Promise<void>;
  setCurrent: (id: number) => void;
  reset: () => void;
}

export const useTenant = create<TenantState>((set, get) => ({
  tenants: [],
  currentId: tenantStorage.get(),
  ready: false,
  error: null,
  // Auswahl-Priorität: Standard-Mandant des Benutzers -> zuletzt verwendeter
  // (localStorage) -> erster zugänglicher.
  async load(preferred) {
    set({ error: null });
    try {
    const { data } = await api.get<Tenant[]>('/tenants');
    const has = (id: number | null | undefined) => id != null && data.some((t) => t.id === id);
    let cur: number | null = null;
    if (has(get().currentId)) cur = get().currentId;
    else if (has(preferred)) cur = preferred!;
    else cur = data[0]?.id ?? null;
    tenantStorage.set(cur);
    queryScope.tenant(cur);
    set({ tenants: data, currentId: cur, ready: true, error: null });
    } catch (e) { set({ error: errorMessage(e), ready: false }); throw e; }
  },
  setCurrent(id) {
    if (!get().tenants.some((tenant) => tenant.id === id)) return;
    queryScope.tenant(id);
    tenantStorage.set(id);
    set({ currentId: id });
  },
  reset() {
    queryScope.tenant(null);
    tenantStorage.set(null);
    set({ tenants: [], currentId: null, ready: false, error: null });
  },
}));

/** Der aktuell ausgewählte Mandant (oder null). */
export const useCurrentTenant = () => useTenant((s) => s.tenants.find((t) => t.id === s.currentId) ?? null);
