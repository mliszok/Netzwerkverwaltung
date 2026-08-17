import axios from 'axios';
import { toast } from '../lib/toast';

const baseURL = (import.meta.env.VITE_API_URL ?? 'http://localhost:3000') + '/api';

export const api = axios.create({ baseURL, withCredentials: true });

let accessToken: string | null = null;

// Alte Versionen persistierten beide Tokens im Web Storage. Beim Upgrade
// entfernen wir diese Werte einmalig; das Refresh-Token ist ab v1.41 nur noch
// als HttpOnly-Cookie vorhanden und fuer JavaScript nicht lesbar.
localStorage.removeItem('nv_access');
localStorage.removeItem('nv_refresh');

export const tokenStore = {
  get access() {
    return accessToken;
  },
  set(access: string) {
    accessToken = access;
  },
  clear() {
    accessToken = null;
  },
};

// Access-Token und aktiven Mandanten an jede Anfrage anhängen.
api.interceptors.request.use((config) => {
  const token = tokenStore.access;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  // Direkt aus localStorage gelesen, um einen Store-Import (Zyklus) zu vermeiden.
  const tenant = localStorage.getItem('nv_tenant');
  if (tenant) {
    config.headers['X-Tenant-Id'] = tenant;
  }
  return config;
});

// Bei 401 einmalig versuchen, den Access-Token per Refresh-Token zu erneuern.
let refreshing: Promise<string | null> | null = null;

export function refreshAccessToken(): Promise<string | null> {
  refreshing =
    refreshing ??
    axios
      .post(`${baseURL}/auth/refresh`, {}, { withCredentials: true })
      .then((r) => {
        tokenStore.set(r.data.accessToken);
        return r.data.accessToken as string;
      })
      .catch(() => {
        tokenStore.clear();
        return null;
      })
      .finally(() => {
        refreshing = null;
      });
  return refreshing;
}

function redirectToLogin() {
  if (!window.location.pathname.endsWith('/login')) {
    window.location.assign('/login');
  }
}

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config ?? {};
    const status: number | undefined = error.response?.status;
    const url: string = original.url ?? '';
    // Auth-Aufrufe (Login/Refresh) behandeln ihre Fehler selbst (inline) – hier
    // keine globalen Toasts/Redirects auslösen.
    const isAuthCall = url.includes('/auth/');

    if (status === 401 && !original._retry && !isAuthCall) {
      original._retry = true;
      try {
        const newToken = await refreshAccessToken();
        if (newToken) {
          original.headers = original.headers ?? {};
          original.headers.Authorization = `Bearer ${newToken}`;
          return api(original);
        }
      } catch {
        tokenStore.clear();
      }
      // Refresh endgültig fehlgeschlagen -> Sitzung abgelaufen.
      if (!isAuthCall) {
        toast.error('Sitzung abgelaufen – bitte neu anmelden.');
        redirectToLogin();
      }
      return Promise.reject(error);
    }

    // Globale Anzeige für übergreifende Fehler. 4xx (außer dem o. g. 401) bleiben
    // bewusst bei den lokalen Inline-Meldungen, um Doppelanzeigen zu vermeiden.
    if (!isAuthCall) {
      if (!error.response) {
        toast.error('Keine Verbindung zum Server.');
      } else if (status !== undefined && status >= 500) {
        toast.error(`Serverfehler (${status}). Bitte später erneut versuchen.`);
      }
    }
    return Promise.reject(error);
  },
);
