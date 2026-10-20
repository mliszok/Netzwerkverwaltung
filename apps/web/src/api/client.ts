import axios, { CanceledError } from 'axios';
import { queryScope } from './queryScope';
import { toast } from '../lib/toast';
import { clearOfflineRooms } from '../lib/offlineWalkthrough';
import { useApprovalProposal } from '../store/approvalProposal';

const baseURL = (import.meta.env.VITE_API_URL ?? '') + '/api';
let sessionChannel: BroadcastChannel | undefined;
try {
  sessionChannel = new BroadcastChannel('nv-session-events');
  sessionChannel.onmessage = (event) => { if (event.data === 'check-session') window.dispatchEvent(new Event('nv-session-check')); };
} catch { /* Ohne BroadcastChannel prüft jeder Tab seine Sitzung regelmäßig selbst. */ }
export function notifySessionChange() { sessionChannel?.postMessage('check-session'); }

export const api = axios.create({ baseURL, withCredentials: true });

let accessToken: string | null = null;
let tokenGeneration = 0;

// Alte Versionen persistierten beide Tokens im Web Storage. Beim Upgrade
// entfernen wir diese Werte einmalig; das Refresh-Token ist ab v1.41 nur noch
// als HttpOnly-Cookie vorhanden und fuer JavaScript nicht lesbar.
try {
  localStorage.removeItem('nv_access');
  localStorage.removeItem('nv_refresh');
} catch { /* Auch bei gesperrtem Storage sind Tokens nur im Speicher. */ }

export const tokenStore = {
  get access() {
    return accessToken;
  },
  set(access: string) {
    tokenGeneration++;
    accessToken = access;
  },
  clear() {
    tokenGeneration++;
    accessToken = null;
  },
};

// Access-Token und aktiven Mandanten an jede Anfrage anhängen.
api.interceptors.request.use((config) => {
  (config as typeof config & { scopeEpoch: number }).scopeEpoch = queryScope.epoch;
  const token = tokenStore.access;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  // Derselbe tabbezogene Kontext wie Anzeige und Cache; niemals fremde Tabs lesen.
  const tenant = queryScope.tenantId;
  if (tenant != null) {
    config.headers['X-Tenant-Id'] = String(tenant);
  } else {
    delete config.headers['X-Tenant-Id'];
  }
  return config;
});

// Bei 401 einmalig versuchen, den Access-Token per Refresh-Token zu erneuern.
let refreshing: Promise<string | null> | null = null;

export function refreshAccessToken(): Promise<string | null> {
  const generation = tokenGeneration;
  refreshing =
    refreshing ??
    axios
      .post(`${baseURL}/auth/refresh`, {}, { withCredentials: true })
      .then((r) => {
        if (generation !== tokenGeneration) throw new CanceledError('Anmeldung gewechselt');
        tokenStore.set(r.data.accessToken);
        return r.data.accessToken as string;
      })
      .catch((error) => {
        if (generation !== tokenGeneration || axios.isCancel(error)) throw new CanceledError('Anmeldung gewechselt');
        // Ein Netz-/Serverfehler sagt nichts über die Gültigkeit des Cookies.
        if ([401, 403].includes(error.response?.status)) { tokenStore.clear(); return null; }
        throw error;
      })
      .finally(() => {
        refreshing = null;
      });
  return refreshing;
}

function redirectToLogin() {
  if (!window.location.pathname.endsWith('/login')) {
    window.location.assign('/login?reason=session-ended&returnTo=' + encodeURIComponent(window.location.pathname + window.location.search));
  }
}

api.interceptors.response.use(
  (res) => {
    if ((res.config as typeof res.config & { scopeEpoch?: number }).scopeEpoch !== queryScope.epoch) throw new CanceledError("Kontext gewechselt");
    if (['post', 'put', 'patch', 'delete'].includes(res.config.method ?? 'get') && !res.data?.dryRun) queryScope.changed(res.config.url ?? '');
    return res;
  },
  async (error) => {
    const original = error.config ?? {};
    if (axios.isCancel(error) || (original.scopeEpoch !== undefined && original.scopeEpoch !== queryScope.epoch)) return Promise.reject(new CanceledError("Kontext gewechselt"));
    const status: number | undefined = error.response?.status;
    if (status === 428 && error.response?.data?.code === 'APPROVAL_REQUIRED') {
      useApprovalProposal.getState().set({ method: error.response.data.method, path: error.response.data.path, payload: original.data, epoch: queryScope.epoch });
    }
    const url: string = original.url ?? '';
    // Auth-Aufrufe (Login/Refresh) behandeln ihre Fehler selbst (inline) – hier
    // keine globalen Toasts/Redirects auslösen.
    const isAuthCall = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/security/reauth', '/auth/mfa/'].some(path => url.includes(path));

    if (status === 401 && !original._retry && !isAuthCall) {
      original._retry = true;
      try {
        const newToken = await refreshAccessToken();
        if (newToken) {
          original.headers = original.headers ?? {};
          original.headers.Authorization = `Bearer ${newToken}`;
          return api(original);
        }
      } catch (refreshError) {
        if (!axios.isCancel(refreshError)) toast.error('Sitzung konnte momentan nicht verlängert werden. Bitte erneut versuchen.');
        return Promise.reject(refreshError);
      }
      // Refresh endgültig fehlgeschlagen -> Sitzung abgelaufen.
      if (!isAuthCall) {
        clearOfflineRooms();
        toast.error('Sitzung beendet oder abgelaufen – bitte neu anmelden.');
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
