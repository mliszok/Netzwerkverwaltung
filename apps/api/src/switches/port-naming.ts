import { NodeKind } from '@prisma/client';

// Port-Namensschema: Muster mit Platzhalter `{n}` (z.B. „Gi1/0/{n}", „1/1/{n}",
// „Port {n}"). Genutzt beim Anlegen, beim Erhöhen der Portanzahl und beim
// Umbenennen aller Daten-Ports eines Switches.

export const PORT_PATTERN_PLACEHOLDER = '{n}';
export const PORT_PATTERN_MAX_LENGTH = 40;

/** Standard-Muster je Knotenart: Switch -> Cisco-Stil, SD-RED -> LANx. */
export const DEFAULT_PORT_PATTERN: Record<NodeKind, string> = {
  SWITCH: 'Gi1/0/{n}',
  SD_RED: 'LAN{n}',
  CUSTOM: 'Port{n}',
};

// SD-RED WAN-/Uplink-Ports heißen „WAN" bzw. „WAN1", „WAN2" … und werden bei
// Portanzahl/Umbenennung nie angefasst.
export const WAN_PORT_PREFIX = 'WAN';

export function wanPortName(index: number, total: number): string {
  return total <= 1 ? WAN_PORT_PREFIX : `${WAN_PORT_PREFIX}${index}`;
}

/** Ist der Port ein WAN-/Uplink-Port einer SD-RED (kein Daten-/LAN-Port)? */
export function isWanPortName(kind: NodeKind, name: string): boolean {
  return kind === NodeKind.SD_RED && name.startsWith(WAN_PORT_PREFIX);
}

/** Gültiges Muster: nicht leer, enthält `{n}`, höchstens 40 Zeichen. */
export function isValidPortPattern(pattern: unknown): pattern is string {
  return (
    typeof pattern === 'string' &&
    pattern.trim().length > 0 &&
    pattern.length <= PORT_PATTERN_MAX_LENGTH &&
    pattern.includes(PORT_PATTERN_PLACEHOLDER)
  );
}

/** Setzt die Portnummer in das Muster ein (alle Vorkommen von `{n}`). */
export function applyPortPattern(pattern: string, n: number): string {
  return pattern.split(PORT_PATTERN_PLACEHOLDER).join(String(n));
}

/**
 * Leitet aus einem vorhandenen Portnamen das Muster ab: die Zahl am Ende wird
 * durch `{n}` ersetzt („1/1/24" -> „1/1/{n}", „Port 7" -> „Port {n}").
 * Liefert null, wenn der Name nicht auf eine Zahl endet.
 */
export function derivePortPattern(name: string): { pattern: string; number: number } | null {
  const m = /^(.*?)(\d+)$/.exec(name.trim());
  if (!m) return null;
  return { pattern: `${m[1]}${PORT_PATTERN_PLACEHOLDER}`, number: Number(m[2]) };
}
