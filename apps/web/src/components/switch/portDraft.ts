// Entwurfszustand des Tabellenmodus („Portliste bearbeiten").
//
// Der Entwurf hält NUR die vom Benutzer angefassten Zellen (Map Port-ID → Patch) und
// lebt getrennt von den Query-Daten: Ein Hintergrund-Refetch tauscht lediglich die
// Basiswerte aus, der Entwurf bleibt unberührt. Alles Weitere (angezeigter Wert,
// „geändert"-Markierung, Änderungszähler, Request-Body) wird daraus ABGELEITET –
// es gibt keine Synchronisation per Effect.

import { useCallback, useMemo, useState } from 'react';
import type { Port, PortMedium, PortMode } from '../../types';

/** Bearbeitbare Spalten einer Tabellenzeile (Formularwerte: leer = nicht gesetzt). */
export interface PortRowForm {
  name: string;
  description: string;
  speed: string;
  duplex: string;
  vlanId: number | null;
  mode: PortMode;
  medium: PortMedium;
}
export type PortField = keyof PortRowForm;
export type PortPatch = Partial<PortRowForm> & { expectedUpdatedAt?: string };
export type PortDraft = ReadonlyMap<number, PortPatch>;
export type SetPortCell = <K extends PortField>(id: number, field: K, value: PortRowForm[K]) => void;

/** Eine Zeile des Requests von PATCH /switches/:id/ports (nur geänderte Felder). */
export interface PortRowItem {
  id: number;
  expectedUpdatedAt?: string;
  name?: string;
  description?: string | null;
  speed?: string | null;
  duplex?: string | null;
  vlanId?: number | null;
  mode?: PortMode;
  medium?: PortMedium;
}
export interface PortRowResult {
  id: number;
  status: 'ok' | 'conflict' | 'skipped';
  reason?: string;
}
export interface PortRowsResponse {
  applied: number;
  items: PortRowResult[];
}

export const portToForm = (p: Port): PortRowForm => ({
  name: p.name,
  description: p.description ?? '',
  speed: p.speed ?? '',
  duplex: p.duplex ?? '',
  vlanId: p.vlanId ?? null,
  mode: p.mode,
  medium: p.medium ?? 'COPPER',
});

const norm = <T>(v: T): T | string => (typeof v === 'string' ? v.trim() : v);

/** Weicht die Entwurfszelle tatsächlich vom (aktuellen) Basiswert ab? */
export function isFieldChanged(base: PortRowForm, patch: PortPatch | undefined, field: PortField): boolean {
  if (!patch || !(field in patch)) return false;
  return norm(patch[field]) !== norm(base[field]);
}

/** Request-Zeile eines Ports oder null, wenn der Entwurf nichts (mehr) ändert. */
export function toRowItem(port: Port, patch: PortPatch | undefined): PortRowItem | null {
  if (!patch) return null;
  const base = portToForm(port);
  const changed = (f: PortField) => isFieldChanged(base, patch, f);
  const item: PortRowItem = { id: port.id };
  if (changed('name')) item.name = (patch.name ?? '').trim();
  if (changed('description')) item.description = patch.description?.trim() || null;
  if (changed('speed')) item.speed = patch.speed?.trim() || null;
  if (changed('duplex')) item.duplex = patch.duplex || null;
  if (changed('vlanId')) item.vlanId = patch.vlanId ?? null;
  if (changed('mode')) item.mode = patch.mode;
  if (changed('medium')) item.medium = patch.medium;
  return Object.keys(item).length > 1 ? { ...item, expectedUpdatedAt: patch.expectedUpdatedAt } : null;
}

export interface PortDraftApi {
  draft: PortDraft;
  /** Konflikt-Begründungen der letzten Prüfung/Speicherung je Port-ID. */
  conflicts: ReadonlyMap<number, string>;
  /** Abgeleitet: Request-Zeilen aller tatsächlich geänderten Ports. */
  items: PortRowItem[];
  dirty: boolean;
  setCell: SetPortCell;
  setConflicts: (results: PortRowResult[]) => void;
  reset: () => void;
}

/**
 * Entwurf der Portliste. `ports` sind die aktuellen Query-Daten; sie fließen nur in
 * die abgeleiteten Werte ein. Zurückgesetzt wird über `reset()` bzw. durch Neu-Mounten
 * des Besitzers (`key={sw.id}`).
 */
export function usePortDraft(ports: Port[]): PortDraftApi {
  const [draft, setDraft] = useState<PortDraft>(() => new Map());
  const [conflicts, setConflictMap] = useState<ReadonlyMap<number, string>>(() => new Map());

  // Stabil (keine Abhängigkeiten), damit memoisierte Zeilen nicht neu rendern.
  const setCell = useCallback<SetPortCell>((id, field, value) => {
    setDraft((prev) => {
      const next = new Map(prev);
      next.set(id, { expectedUpdatedAt: prev.get(id)?.expectedUpdatedAt ?? ports.find(p => p.id === id)?.updatedAt, ...prev.get(id), [field]: value });
      return next;
    });
    // Eine bearbeitete Zeile gilt bis zur nächsten Prüfung nicht mehr als Konflikt.
    setConflictMap((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  }, [ports]);

  const setConflicts = useCallback((results: PortRowResult[]) => {
    setConflictMap(new Map(results.filter((r) => r.status === 'conflict').map((r) => [r.id, r.reason ?? 'Konflikt'])));
  }, []);

  const reset = useCallback(() => {
    setDraft(new Map());
    setConflictMap(new Map());
  }, []);

  const items = useMemo(
    () => ports.map((p) => toRowItem(p, draft.get(p.id))).filter((i): i is PortRowItem => i != null),
    [ports, draft],
  );

  return { draft, conflicts, items, dirty: items.length > 0, setCell, setConflicts, reset };
}
