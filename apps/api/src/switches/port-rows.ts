import { PortMedium, PortMode } from '@prisma/client';

/**
 * Reine Konfliktlogik der Sammelbearbeitung „je Port eigene Werte"
 * (PATCH /switches/:id/ports). Ohne Datenbank, damit sie als Unit-Test pruefbar ist.
 */

export type PortRowStatus = 'ok' | 'conflict' | 'skipped';

/** Bearbeitbare Felder eines Ports im Tabellenmodus. */
export interface PortRowValues {
  name: string;
  description: string | null;
  speed: string | null;
  duplex: string | null;
  vlanId: number | null;
  mode: PortMode;
  medium: PortMedium;
}
export interface PortRowCurrent extends PortRowValues {
  id: number;
  updatedAt?: Date | string;
}
export interface PortRowInput extends Partial<PortRowValues> {
  id: number;
  expectedUpdatedAt?: string;
}
export interface PortRowResult {
  id: number;
  status: PortRowStatus;
  reason?: string;
}
/** Tatsaechliche Aenderung eines Ports (nur Felder, die sich unterscheiden). */
export interface PortRowChange {
  id: number;
  data: Partial<PortRowValues>;
  before: Partial<PortRowValues>;
}

export const PORT_NAME_MAX_LENGTH = 100;
// Zwischenname der Zweiphasen-Umbenennung (siehe renamePorts) – als Zielname gesperrt.
export const PORT_TEMP_NAME_PREFIX = '~umbenennung~';

const textOrNull = (v: string | null): string | null => v?.trim() || null;

/** Normalisierte, tatsaechlich abweichende Felder einer Zeile gegenueber dem Bestand. */
function diffRow(current: PortRowCurrent, item: PortRowInput): PortRowChange {
  const data: Partial<PortRowValues> = {};
  const before: Partial<PortRowValues> = {};
  const set = <K extends keyof PortRowValues>(key: K, value: PortRowValues[K]) => {
    if (value === current[key]) return;
    data[key] = value;
    before[key] = current[key];
  };
  if (item.name !== undefined) set('name', item.name.trim());
  if (item.description !== undefined) set('description', textOrNull(item.description));
  if (item.speed !== undefined) set('speed', textOrNull(item.speed));
  if (item.duplex !== undefined) set('duplex', textOrNull(item.duplex));
  if (item.vlanId !== undefined) set('vlanId', item.vlanId);
  if (item.mode !== undefined) set('mode', item.mode);
  if (item.medium !== undefined) set('medium', item.medium);
  return { id: current.id, data, before };
}

function invalidName(name: string): string | null {
  if (!name) return 'Der Portname darf nicht leer sein.';
  if (name.length > PORT_NAME_MAX_LENGTH) {
    return `Der Portname darf höchstens ${PORT_NAME_MAX_LENGTH} Zeichen lang sein.`;
  }
  if (name.startsWith(PORT_TEMP_NAME_PREFIX)) return `Portnamen dürfen nicht mit „${PORT_TEMP_NAME_PREFIX}" beginnen.`;
  return null;
}

/**
 * Plant die Sammelaenderung: je Zeile ok/conflict/skipped plus die zu schreibenden
 * Aenderungen. Die Namens-Eindeutigkeit wird gegen die ZIELMENGE geprueft (alle
 * Ports des Knotens nach Anwendung aller Zeilen) – dadurch ist ein Namenstausch
 * (Port 1 <-> 2) erlaubt, waehrend Dubletten im Request und gegenueber
 * unveraenderten Ports je Zeile als Konflikt gemeldet werden.
 *
 * `allPorts` = saemtliche Ports des Knotens; jede Zeile muss darin vorkommen
 * (die Zugehoerigkeit prueft der Aufrufer vorab -> 404).
 */
export function planPortRows(
  allPorts: PortRowCurrent[],
  items: PortRowInput[],
): { rows: PortRowResult[]; changes: PortRowChange[] } {
  const byId = new Map(allPorts.map((p) => [p.id, p]));
  const rows: PortRowResult[] = [];
  const candidates: { index: number; change: PortRowChange }[] = [];
  const seenIds = new Set<number>();

  for (const item of items) {
    const current = byId.get(item.id);
    if (!current) {
      rows.push({ id: item.id, status: 'conflict', reason: 'Port gehört nicht zu diesem Netzwerkknoten.' });
      continue;
    }
    if (item.expectedUpdatedAt && current.updatedAt && new Date(current.updatedAt).toISOString() !== item.expectedUpdatedAt) {
      rows.push({ id: item.id, status: 'conflict', reason: 'Der Port wurde inzwischen geändert. Bitte aktuelle Werte laden und vergleichen.' });
      continue;
    }
    if (seenIds.has(item.id)) {
      rows.push({ id: item.id, status: 'conflict', reason: `Port „${current.name}" kommt in der Liste mehrfach vor.` });
      continue;
    }
    seenIds.add(item.id);

    const change = diffRow(current, item);
    const reason = change.data.name !== undefined ? invalidName(change.data.name) : null;
    if (reason) {
      rows.push({ id: item.id, status: 'conflict', reason });
      continue;
    }
    if (!Object.keys(change.data).length) {
      rows.push({ id: item.id, status: 'skipped', reason: 'Keine Änderung.' });
      continue;
    }
    candidates.push({ index: rows.length, change });
    rows.push({ id: item.id, status: 'ok' });
  }

  // Zielmenge der Namen: Bestand, ueberlagert von allen gueltigen Umbenennungen.
  const targetName = new Map(allPorts.map((p) => [p.id, p.name]));
  for (const c of candidates) if (c.change.data.name !== undefined) targetName.set(c.change.id, c.change.data.name);
  const holders = new Map<string, number>();
  for (const name of targetName.values()) holders.set(name, (holders.get(name) ?? 0) + 1);

  const changes: PortRowChange[] = [];
  for (const c of candidates) {
    const name = c.change.data.name;
    if (name !== undefined && (holders.get(name) ?? 0) > 1) {
      const renamedToo = candidates.some((o) => o.change.id !== c.change.id && o.change.data.name === name);
      rows[c.index] = {
        id: c.change.id,
        status: 'conflict',
        reason: renamedToo
          ? `Portname „${name}" wird in der Liste mehrfach vergeben.`
          : `Portname „${name}" ist auf diesem Netzwerkknoten bereits vergeben.`,
      };
      continue;
    }
    changes.push(c.change);
  }
  return { rows, changes };
}
