import type { Outlet } from '../../types';

export const OUTLET_SORT_COLUMNS = [
  { key: 'label', label: 'Bezeichnung' },
  { key: 'room', label: 'Raum' },
  { key: 'patchPanelPort', label: 'Patchfeld-Port' },
  { key: 'status', label: 'Status' },
  { key: 'devices', label: 'Geräte' },
] as const;

export type OutletSortKey = (typeof OUTLET_SORT_COLUMNS)[number]['key'];
export type OutletSortDirection = 'asc' | 'desc';

export function outletSortKey(value: unknown): OutletSortKey {
  return OUTLET_SORT_COLUMNS.find((column) => column.key === value)?.key ?? 'label';
}

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

export function sortOutlets(outlets: readonly Outlet[], key: OutletSortKey, direction: OutletSortDirection): Outlet[] {
  const factor = direction === 'asc' ? 1 : -1;
  return [...outlets].sort((a, b) => {
    let compared = 0;
    if (key === 'room') {
      const left = a.room?.name.trim();
      const right = b.room?.name.trim();
      // Fehlende Zuordnungen bleiben in beiden Richtungen am Ende.
      if (!left !== !right) return left ? -1 : 1;
      compared = collator.compare(left ?? '', right ?? '');
    } else if (key === 'patchPanelPort') {
      const left = a.patchPanelPort;
      const right = b.patchPanelPort;
      if (!left !== !right) return left ? -1 : 1;
      if (left && right) {
        compared =
          collator.compare(left.patchPanel?.name ?? 'Patchfeld', right.patchPanel?.name ?? 'Patchfeld') ||
          left.number - right.number;
      }
    } else if (key === 'devices') {
      compared = (a.devices?.length ?? 0) - (b.devices?.length ?? 0);
    } else if (key === 'status') {
      // Alphabetisch: Defekt vor OK.
      compared = Number(!a.defective) - Number(!b.defective);
    } else {
      compared = collator.compare(a.label, b.label);
    }
    return compared * factor || collator.compare(a.label, b.label) || a.id - b.id;
  });
}
