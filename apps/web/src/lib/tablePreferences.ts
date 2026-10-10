import { usePersistentState } from './usePersistentState';
export interface TablePreferences { version: 2; sort: string | null; direction: 'asc' | 'desc'; hidden: string[]; order: string[]; widths: Record<string, number> }
export const EMPTY_TABLE: TablePreferences = { version: 2, sort: null, direction: 'asc', hidden: [], order: [], widths: {} };
export function parseTablePreferences(raw: string): TablePreferences {
  try {
    const v = JSON.parse(raw);
    // Nummerische Altspalten werden bewusst zurückgesetzt: ihre frühere Bedeutung
    // lässt sich nach Rollen-/Schemawechsel nicht zuverlässig rekonstruieren.
    if (v.version !== 2) return EMPTY_TABLE;
    const valid = (n: unknown): n is string => typeof n === 'string' && n.length > 0 && n.length < 160;
    const ids = (a: unknown) => Array.isArray(a) ? [...new Set(a.filter(valid))] : [];
    return { version: 2, sort: valid(v.sort) ? v.sort : null, direction: v.direction === 'desc' ? 'desc' : 'asc', hidden: ids(v.hidden), order: ids(v.order), widths: Object.fromEntries(Object.entries(v.widths ?? {}).filter(([key, n]) => valid(key) && typeof n === 'number' && n >= 60 && n <= 600)) as Record<string, number> };
  } catch { return EMPTY_TABLE; }
}
export function useTablePreferences(scope: string) {
  const [raw, setRaw] = usePersistentState('nv_table_' + scope, '');
  return [parseTablePreferences(raw), (value: TablePreferences) => setRaw(JSON.stringify(value)), raw, setRaw] as const;
}
