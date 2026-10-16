// Gemeinsame Helfer für die Port-Ansicht eines Netzwerkknotens (Switch/SD-RED):
// Port-Klassifikation, Kurzlabels, Barrierefreiheits-Texte, Spaltenlayout,
// Bereichs-Parser („1-24, 30") und das Port-Namensschema (Platzhalter {n}).
// Spiegelt apps/api/src/switches/port-naming.ts (Vorlagen, Grenzen).

import type { QueryKey } from '@tanstack/react-query';
import { queryKeys } from '../../api/queries';
import { connectionLabels, observedLink, portConnection } from '../../lib/connectionStatus';
import { outletAtSwitchPort } from '../../lib/outletOccupancy';
import type { NodeKind, Port, SwitchModel } from '../../types';

// ---------------------------------------------------------------------------
// Namensschema
// ---------------------------------------------------------------------------

export const PORT_PATTERN_PLACEHOLDER = '{n}';
export const PORT_PATTERN_MAX_LENGTH = 40;

export interface PortPatternPreset {
  key: string;
  label: string;
  pattern: string;
}

/** Vorlagen für das Port-Namensschema (Anlegen-Dialog und „Ports umbenennen"). */
export const PORT_PATTERN_PRESETS: PortPatternPreset[] = [
  { key: 'cisco', label: 'Cisco – Gi1/0/{n}', pattern: 'Gi1/0/{n}' },
  { key: 'aruba', label: 'Aruba/HPE – 1/1/{n}', pattern: '1/1/{n}' },
  { key: 'unifi', label: 'UniFi – Port {n}', pattern: 'Port {n}' },
  { key: 'lan', label: 'SD-RED – LAN{n}', pattern: 'LAN{n}' },
  { key: 'number', label: 'Nur Nummer – {n}', pattern: '{n}' },
];

/** Standard-Schema je Knotenart (wie im Backend). */
export const DEFAULT_PORT_PATTERN: Record<NodeKind, string> = {
  SWITCH: 'Gi1/0/{n}',
  SD_RED: 'LAN{n}',
  CUSTOM: 'Port{n}',
};

export function isValidPortPattern(pattern: string): boolean {
  return (
    pattern.trim().length > 0 && pattern.length <= PORT_PATTERN_MAX_LENGTH && pattern.includes(PORT_PATTERN_PLACEHOLDER)
  );
}

/** Setzt die Portnummer in das Muster ein (alle Vorkommen von {n}). */
export function applyPortPattern(pattern: string, n: number): string {
  return pattern.split(PORT_PATTERN_PLACEHOLDER).join(String(n));
}

/** Die ersten `count` Namen eines Musters als Vorschau („Gi1/0/1, Gi1/0/2, Gi1/0/3"). */
export function previewPortNames(pattern: string, startIndex: number, count = 3): string[] {
  if (!isValidPortPattern(pattern) || count <= 0) return [];
  return Array.from({ length: count }, (_, i) => applyPortPattern(pattern, startIndex + i));
}

// ---------------------------------------------------------------------------
// Auswahlwerte (Port-Editor und Tabellenmodus)
// ---------------------------------------------------------------------------

/** Häufige Port-Geschwindigkeiten als Vorschläge (Freitext bleibt möglich). */
export const SPEED_OPTIONS = ['10M', '100M', '1G', '2.5G', '5G', '10G', '25G', '40G', '100G'];
export const DUPLEX_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: '– nicht gesetzt –' },
  { value: 'auto', label: 'Auto' },
  { value: 'full', label: 'Vollduplex' },
  { value: 'half', label: 'Halbduplex' },
];

// ---------------------------------------------------------------------------
// Port-Klassifikation
// ---------------------------------------------------------------------------

/** WAN-/Uplink-Port einer SD-RED (Name beginnt mit „WAN"). */
export function isWanPort(port: Pick<Port, 'name'>): boolean {
  return port.name.startsWith('WAN');
}

/** SFP-/Glasfaser-Port (Slot statt Kupfer-RJ45). */
export function isSfpPort(port: Pick<Port, 'medium'>): boolean {
  return port.medium === 'SFP';
}

/** Daten-/LAN-Port (bei der SD-RED ohne die WAN-Ports) – nur diese werden umbenannt. */
export function isDataPort(sw: Pick<SwitchModel, 'kind'>, port: Pick<Port, 'name'>): boolean {
  return sw.kind !== 'SD_RED' || !isWanPort(port);
}

/** Nummer am Ende des Portnamens (Gi1/0/24 → 24, LAN3 → 3, WAN → null). */
export function portNumber(port: Pick<Port, 'name'>): number | null {
  const m = /(\d+)$/.exec(port.name);
  return m ? Number(m[1]) : null;
}

/** Kurzlabel für die Kachel: Gi1/0/24 → 24, LAN3 → 3, WAN → WAN. */
export function portShortLabel(port: Pick<Port, 'name'>): string {
  const n = portNumber(port);
  return n != null ? String(n) : port.name.slice(0, 3);
}

/** Zugänglicher Name einer Port-Kachel („Port Gi1/0/24: Aktiv, VLAN 10, SFP, ausgewählt"). */
export function portAriaLabel(port: Port, opts?: { selected?: boolean; active?: boolean }): string {
  const parts = [connectionLabels[portConnection(port).state], portConnection(port).reason];
  const shared = outletAtSwitchPort(port)?.devices?.length ?? 0;
  if (shared > 1) parts.push(`${shared} Geräte, geteilte Datendose`);
  if (port.vlan) parts.push(`VLAN ${port.vlan.vlanId}`);
  if (isSfpPort(port)) parts.push('SFP');
  parts.push(observedLink(port, Date.now()).label);
  if (opts?.selected) parts.push('ausgewählt');
  if (opts?.active) parts.push('geöffnet');
  return `Port ${port.name}: ${parts.join(', ')}`;
}

/**
 * Ports in Spalten zu je 2 (oben ungerade, unten gerade) wie auf echter Hardware.
 * Sonderports als abgesetzte Gruppe: SD-RED → LAN | WAN, Switch → Kupfer | SFP.
 * Ergebnis: Gruppen → Spalten → Ports.
 */
export function portColumns(sw: Pick<SwitchModel, 'kind' | 'ports'>): Port[][][] {
  const ports = sw.ports ?? [];
  const toColumns = (ps: Port[]) => {
    const cols: Port[][] = [];
    for (let i = 0; i < ps.length; i += 2) cols.push(ps.slice(i, i + 2));
    return cols;
  };
  const [main, special] =
    sw.kind === 'SD_RED'
      ? [ports.filter((p) => !isWanPort(p)), ports.filter(isWanPort)]
      : [ports.filter((p) => !isSfpPort(p)), ports.filter(isSfpPort)];
  return [toColumns(main), toColumns(special)].filter((g) => g.length > 0);
}

/** Anzeige-Reihenfolge der Ports (wie im Raster: Hauptgruppe, dann Sondergruppe). */
export function portsInDisplayOrder(sw: Pick<SwitchModel, 'kind' | 'ports'>): Port[] {
  return portColumns(sw).flat(2);
}

// ---------------------------------------------------------------------------
// Bereichsauswahl
// ---------------------------------------------------------------------------

/**
 * Parst eine Bereichsangabe wie „1-24, 30, 33–36" zu einer sortierten Liste
 * eindeutiger Portnummern. Ungültige Teile werden ignoriert; Bereiche über
 * 1024 Elemente werden gekappt.
 */
export function parsePortRange(text: string): number[] {
  const out = new Set<number>();
  for (const raw of text.split(/[,;\s]+/)) {
    const part = raw.trim();
    if (!part) continue;
    const m = /^(\d+)\s*[-–—]\s*(\d+)$/.exec(part);
    if (m) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      const [from, to] = a <= b ? [a, b] : [b, a];
      for (let n = from; n <= Math.min(to, from + 1024); n++) out.add(n);
    } else if (/^\d+$/.test(part)) {
      out.add(Number(part));
    }
  }
  return [...out].sort((x, y) => x - y);
}

// ---------------------------------------------------------------------------
// Query-Invalidierung
// ---------------------------------------------------------------------------

/** Query-Keys, die nach einer Port-Änderung an einem Switch veraltet sind. */
export function switchInvalidationKeys(switchId: number | string): QueryKey[] {
  return [
    queryKeys.switches.detail(switchId),
    queryKeys.switches.all,
    queryKeys.dashboard.stats,
    queryKeys.vlans.all,
    queryKeys.topology.links,
  ];
}
