import axios from 'axios';

const baseURL = (import.meta.env.VITE_API_URL ?? 'http://localhost:3000') + '/api';

export const api = axios.create({ baseURL });

const ACCESS_KEY = 'nv_access';
const REFRESH_KEY = 'nv_refresh';

export const tokenStore = {
  get access() {
    return localStorage.getItem(ACCESS_KEY);
  },
  get refresh() {
    return localStorage.getItem(REFRESH_KEY);
  },
  set(access: string, refresh: string) {
    localStorage.setItem(ACCESS_KEY, access);
    localStorage.setItem(REFRESH_KEY, refresh);
  },
  clear() {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
  },
};

// Access-Token und aktiven Mandanten an jede Anfrage anhaengen.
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

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    if (error.response?.status === 401 && !original._retry && tokenStore.refresh) {
      original._retry = true;
      try {
        refreshing =
          refreshing ??
          axios
            .post(`${baseURL}/auth/refresh`, { refreshToken: tokenStore.refresh })
            .then((r) => {
              tokenStore.set(r.data.accessToken, r.data.refreshToken);
              return r.data.accessToken as string;
            })
            .catch(() => {
              tokenStore.clear();
              return null;
            })
            .finally(() => {
              refreshing = null;
            });
        const newToken = await refreshing;
        if (newToken) {
          original.headers.Authorization = `Bearer ${newToken}`;
          return api(original);
        }
      } catch {
        tokenStore.clear();
      }
    }
    return Promise.reject(error);
  },
);
