// Helfer rund um die abgeleitete Verortung von Objekten über die Standort-Kette
// Raum -> Etage -> Gebäude -> Standort. Switch/Patchfeld erben den Raum über ihr
// Rack, Datendosen/Geräte hängen direkt am Raum. Fehlt die Kette (kein Rack/Raum),
// landet das Objekt in der Gruppe „Nicht zugeordnet".

import type { Room, Site, Floor } from '../types';

/** Label für Objekte ohne ableitbaren Standort/Etage. */
export const UNASSIGNED = 'Nicht zugeordnet';

export function siteOf(room?: Room | null): Site | undefined {
  return room?.floor?.building?.site ?? undefined;
}
export function floorOf(room?: Room | null): Floor | undefined {
  return room?.floor ?? undefined;
}

/** Standortname oder „Nicht zugeordnet". */
export function siteName(room?: Room | null): string {
  return siteOf(room)?.name ?? UNASSIGNED;
}
/** Etagenname oder „Nicht zugeordnet". */
export function floorName(room?: Room | null): string {
  return floorOf(room)?.name ?? UNASSIGNED;
}

/** True, wenn das Objekt zum gewählten Standort gehört (siteId === null = alle). */
export function matchesSite(room: Room | null | undefined, siteId: number | null): boolean {
  if (siteId == null) return true;
  return siteOf(room)?.id === siteId;
}

export interface FloorGroup<T> {
  /** Stabiler React-Key. */
  key: string;
  siteName: string;
  floorName: string;
  /** Anzeige „Standort / Etage" bzw. „Nicht zugeordnet". */
  label: string;
  items: T[];
}

/**
 * Gruppiert Objekte nach Etage (innerhalb des Standorts), sortiert nach
 * Standort -> Etage; „Nicht zugeordnet" steht immer am Ende. Die Reihenfolge
 * innerhalb einer Gruppe bleibt erhalten (Backend liefert bereits sortiert).
 */
export function groupByFloor<T>(items: T[], getRoom: (t: T) => Room | null | undefined): FloorGroup<T>[] {
  const map = new Map<string, FloorGroup<T>>();
  for (const it of items) {
    const room = getRoom(it);
    const site = siteOf(room);
    const floor = floorOf(room);
    const key = floor ? `f${floor.id}` : 'none';
    let group = map.get(key);
    if (!group) {
      group = {
        key,
        siteName: site?.name ?? '',
        floorName: floor?.name ?? '',
        label: floor ? [site?.name, floor.name].filter(Boolean).join(' / ') : UNASSIGNED,
        items: [],
      };
      map.set(key, group);
    }
    group.items.push(it);
  }
  return [...map.values()].sort((a, b) => {
    if (a.key === 'none') return 1;
    if (b.key === 'none') return -1;
    return a.siteName.localeCompare(b.siteName) || a.floorName.localeCompare(b.floorName);
  });
}
