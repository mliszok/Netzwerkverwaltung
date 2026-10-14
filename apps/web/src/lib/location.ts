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
  /** Stabiler React-Key (eindeutig über Standort+Etage). */
  key: string;
  floorName: string;
  /** Numerische Etage (z.B. 0 = EG, 2 = 2. OG); null wenn nicht gepflegt. */
  floorLevel: number | null;
  /** Anzeige der Etage („Erdgeschoss" bzw. „Nicht zugeordnet"). */
  label: string;
  items: T[];
}

export interface SiteGroup<T> {
  /** Stabiler React-Key (`s<id>` bzw. `none`). */
  key: string;
  /** Standortname bzw. „Nicht zugeordnet". */
  siteName: string;
  /** Gesamtzahl der Objekte über alle Etagen. */
  count: number;
  floors: FloorGroup<T>[];
}

/** Etagen innerhalb eines Standorts sortieren: nach level (EG vor OG), level-lose ans Ende. */
function sortFloors<T>(a: FloorGroup<T>, b: FloorGroup<T>): number {
  const aNone = a.key.endsWith('-none');
  const bNone = b.key.endsWith('-none');
  if (aNone && !bNone) return 1;
  if (bNone && !aNone) return -1;
  if (a.floorLevel != null && b.floorLevel != null) return a.floorLevel - b.floorLevel;
  if (a.floorLevel != null) return -1;
  if (b.floorLevel != null) return 1;
  return a.floorName.localeCompare(b.floorName);
}

/**
 * Gruppiert Objekte hierarchisch nach Standort -> Etage -> Objekte. Standorte
 * alphabetisch, Etagen nach numerischer Etage (level; EG vor 2. OG). „Nicht
 * zugeordnet" steht jeweils am Ende. Objekte mit Standort aber ohne Etage landen
 * in der Etagengruppe „Nicht zugeordnet" *innerhalb* ihres Standorts.
 */
export function groupBySiteThenFloor<T>(items: T[], getRoom: (t: T) => Room | null | undefined): SiteGroup<T>[] {
  const sites = new Map<string, { siteName: string; sortOrder: number; floors: Map<string, FloorGroup<T>> }>();
  for (const it of items) {
    const room = getRoom(it);
    const site = siteOf(room);
    const floor = floorOf(room);
    const siteKey = site ? `s${site.id}` : 'none';
    let s = sites.get(siteKey);
    if (!s) {
      s = { siteName: site?.name ?? UNASSIGNED, sortOrder: site?.sortOrder ?? 0, floors: new Map() };
      sites.set(siteKey, s);
    }
    const floorKey = `${siteKey}-${floor ? `f${floor.id}` : 'none'}`;
    let f = s.floors.get(floorKey);
    if (!f) {
      f = {
        key: floorKey,
        floorName: floor?.name ?? '',
        floorLevel: floor?.level ?? null,
        label: floor ? [floor.building?.name, floor.name].filter(Boolean).join(' · ') : UNASSIGNED,
        items: [],
      };
      s.floors.set(floorKey, f);
    }
    f.items.push(it);
  }
  return (
    [...sites.entries()]
      .map(([key, s]) => ({
        key,
        siteName: s.siteName,
        sortOrder: s.sortOrder,
        count: [...s.floors.values()].reduce((n, f) => n + f.items.length, 0),
        floors: [...s.floors.values()].sort(sortFloors),
      }))
      // Standorte in der manuellen Reihenfolge (sortOrder) wie auf der Standorte-Seite,
      // „Nicht zugeordnet" stets ans Ende.
      .sort((a, b) => {
        if (a.key === 'none') return 1;
        if (b.key === 'none') return -1;
        return a.sortOrder - b.sortOrder || a.siteName.localeCompare(b.siteName);
      })
      // sortOrder ist nur ein Sortier-Hilfsfeld und gehört nicht in den SiteGroup-Typ.
      .map(({ sortOrder: _sortOrder, ...group }) => group)
  );
}

/** Alle Klapp-Schlüssel (Standorte + Etagen) – für „Alle aus-/einklappen". */
export function allGroupKeys<T>(groups: SiteGroup<T>[]): string[] {
  return groups.flatMap((s) => [s.key, ...s.floors.map((f) => f.key)]);
}

export interface RoomGroup<T> {
  key: string;
  label: string;
  items: T[];
}
/** Ergänzt Räume, ohne die bestehende Standort-/Etagenreihenfolge zu verändern. */
export function groupBySiteThenFloorThenRoom<T>(
  items: T[],
  getRoom: (item: T) => Room | null | undefined,
  roomDirection: 'asc' | 'desc' = 'asc',
) {
  return groupBySiteThenFloor(items, getRoom).map((site) => ({
    ...site,
    floors: site.floors.map((floor) => {
      const rooms = new Map<string, RoomGroup<T>>();
      for (const item of floor.items) {
        const room = getRoom(item);
        const key = `${floor.key}-${room ? `r${room.id}` : 'rnone'}`;
        let group = rooms.get(key);
        if (!group) {
          group = { key, label: room?.name || UNASSIGNED, items: [] };
          rooms.set(key, group);
        }
        group.items.push(item);
      }
      return {
        ...floor,
        rooms: [...rooms.values()].sort((a, b) =>
          a.key.endsWith('-rnone')
            ? 1
            : b.key.endsWith('-rnone')
              ? -1
              : a.label.localeCompare(b.label, 'de', { numeric: true }) * (roomDirection === 'desc' ? -1 : 1),
        ),
      };
    }),
  }));
}
