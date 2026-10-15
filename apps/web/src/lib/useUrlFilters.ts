import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePersistentState } from './usePersistentState';

type Filters = Record<string, string | boolean>;
type Values<T> = { [K in keyof T]: T[K] extends boolean ? boolean : string };
const subscribeUrl = (listener: () => void) => {
  window.addEventListener('popstate', listener);
  window.addEventListener('nv-url-filters', listener);
  return () => {
    window.removeEventListener('popstate', listener);
    window.removeEventListener('nv-url-filters', listener);
  };
};

/** The URL wins, including an explicitly empty view. Storage supplies only the
 * first visit without filter parameters. Read the current URL when writing so
 * saved views can update several controls in one event without losing values. */
export function useUrlFilters<T extends Filters>(storageKey: string, defaults: T) {
  const location = useLocation();
  const navigate = useNavigate();
  const search = useSyncExternalStore(subscribeUrl, () => window.location.search);
  const [stored, setStored] = usePersistentState<Values<T>>(storageKey, defaults as Values<T>);
  const read = (search: string): Values<T> => {
    const params = new URLSearchParams(search);
    if (!params.has('filters') && !Object.keys(defaults).some(key => params.has(key))) return stored;
    return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => {
      const raw = params.get(key);
      return [key, typeof fallback === 'boolean' ? raw === '1' : raw ?? fallback];
    })) as Values<T>;
  };
  const values = read(search);
  const update = useCallback((patch: Partial<Values<T>>, replace = false) => {
    const params = new URLSearchParams(window.location.search);
    const next = { ...read(window.location.search), ...patch };
    params.set('filters', '1');
    for (const [key, fallback] of Object.entries(defaults)) {
      const value = next[key];
      if (value === fallback) params.delete(key);
      else params.set(key, typeof value === 'boolean' ? value ? '1' : '0' : value);
    }
    navigate({ pathname: location.pathname, search: params.toString(), hash: location.hash }, { replace });
    // BrowserRouter may render in a transition. Controlled inputs must observe
    // the already updated URL before the input event finishes.
    window.dispatchEvent(new Event('nv-url-filters'));
    setStored(next);
  // read is deliberately evaluated against the latest URL when invoked.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaults, stored, setStored, navigate, location.pathname, location.hash]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has('filters')) update({}, true);
    // Restore a session preference once on entering the list, never on Back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return [values, update] as const;
}
