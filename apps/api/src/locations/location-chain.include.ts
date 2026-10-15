import { Prisma } from '@prisma/client';

/**
 * Wiederverwendbare Prisma-Includes für die Standortkette
 * Raum -> Etage -> Gebäude -> Standort. Bisher war dieses Objekt in vielen
 * Modulen kopiert (Analyse 1.4); hier liegt die eine Definition.
 *
 * Verwendung:
 *   include: { room: { include: roomChainInclude } }      // an einem Objekt mit Raum
 *   include: roomWithChainInclude                         // Kurzform dafür
 *   include: rackLocationInclude                          // Switch/Panel -> Rack -> Raum -> ...
 */

/** Etage -> Gebäude -> Standort (für Includes auf einer Etage). */
export const floorChainInclude = {
  building: { include: { site: true } },
} satisfies Prisma.FloorInclude;

/** Raum -> Etage -> Gebäude -> Standort (für Includes auf einem Raum). */
export const roomChainInclude = {
  floor: { include: floorChainInclude },
} satisfies Prisma.RoomInclude;

/** Schlanke Standortkette für Geräte- und Dosenlisten, ohne Detail-Nutzdaten. */
export const roomListSelect = {
  id: true, name: true, floorId: true,
  floor: { select: {
    id: true, name: true, level: true, buildingId: true,
    building: { select: {
      id: true, name: true, siteId: true,
      site: { select: { id: true, name: true, sortOrder: true } },
    } },
  } },
} satisfies Prisma.RoomSelect;

/** `room` inkl. vollständiger Kette – für Objekte mit `roomId` (Gerät, Dose, Rack). */
export const roomWithChainInclude = {
  room: { include: roomChainInclude },
};

/** `rack` inkl. Raum und Kette – für Objekte mit `rackId` (Switch, Patchfeld, Rack-Gerät). */
export const rackLocationInclude = {
  rack: { include: roomWithChainInclude },
};

/**
 * Schlanke Switch-Zeile für Standort-/Raum-Detailseiten. Bewusst kein
 * Voll-Datensatz, damit verschlüsselte SNMP-Spalten (`*Enc`) nie in
 * Standort-Antworten landen (Analyse 1.1).
 */
export const switchRowSelect = {
  id: true,
  hostname: true,
  kind: true,
  rackId: true,
  rackPosition: true,
  rackUnits: true,
  managementIp: true,
  vendor: true,
  model: true,
} satisfies Prisma.SwitchSelect;
