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
  /** Numerische Etage (z.B. 0 = EG, 2 = 2. OG); null wenn nicht gepflegt. */
  floorLevel: number | null;
  /** Anzeige „Standort / Etage" bzw. „Nicht zugeordnet". */
  label: string;
  items: T[];
}

/**
 * Gruppiert Objekte nach Etage (innerhalb des Standorts), sortiert nach
 * Standort -> Etage; „Nicht zugeordnet" steht immer am Ende. Die Etagen werden
 * – wie auf der Standort-Seite – nach numerischer Etage (level) sortiert, damit
 * z.B. Erdgeschoss vor dem 2. Obergeschoss steht (nicht alphabetisch). Etagen
 * ohne gepflegtes level kommen ans Ende, ersatzweise nach Name. Die Reihenfolge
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
        floorLevel: floor?.level ?? null,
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
    const bySite = a.siteName.localeCompare(b.siteName);
    if (bySite !== 0) return bySite;
    // Innerhalb eines Standorts nach Etage (level) sortieren; fehlt level,
    // ans Ende und ersatzweise alphabetisch nach Etagenname.
    if (a.floorLevel != null && b.floorLevel != null) return a.floorLevel - b.floorLevel;
    if (a.floorLevel != null) return -1;
    if (b.floorLevel != null) return 1;
    return a.floorName.localeCompare(b.floorName);
  });
}
