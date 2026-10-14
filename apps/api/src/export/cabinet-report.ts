import { Prisma } from '@prisma/client';
import { roomWithChainInclude } from '../locations/location-chain.include';

const peerSelect = {
  name: true,
  switch: { select: { hostname: true, rack: { include: roomWithChainInclude } } },
} satisfies Prisma.PortSelect;
const outletSelect = {
  label: true,
  defective: true,
  room: roomWithChainInclude.room,
  devices: { select: { name: true }, orderBy: { name: 'asc' as const } },
} satisfies Prisma.OutletSelect;
const panelEndSelect = {
  number: true,
  patchPanel: { select: { name: true } },
  outlet: { select: outletSelect },
  switchPort: { select: peerSelect },
} satisfies Prisma.PatchPanelPortSelect;

/** Only documentation fields; never load SNMP credentials into an export. */
export const cabinetSwitchSelect = {
  hostname: true,
  kind: true,
  managementIp: true,
  vendor: true,
  model: true,
  rackPosition: true,
  rackUnits: true,
  rack: { include: roomWithChainInclude },
  ports: {
    select: {
      id: true,
      name: true,
      medium: true,
      status: true,
      mode: true,
      description: true,
      vlan: { select: { vlanId: true } },
      taggedVlans: { select: { vlan: { select: { vlanId: true } } } },
      device: { select: { name: true, room: roomWithChainInclude.room } },
      linkedPort: { select: peerSelect },
      linkedFrom: { select: peerSelect },
      patchPanelPort: {
        select: {
          ...panelEndSelect,
          linkedPanelPort: { select: panelEndSelect },
          linkedFromPanelPort: { select: panelEndSelect },
        },
      },
    },
  },
} satisfies Prisma.SwitchSelect;

export type CabinetSwitch = Prisma.SwitchGetPayload<{ select: typeof cabinetSwitchSelect }>;
export type CabinetState = 'Belegt' | 'Gepatcht' | 'Frei' | 'Reserviert' | 'Prüfen' | 'Uplink' | 'Fehler';
export interface CabinetRow {
  port: string;
  patch: string;
  outlet: string;
  room: string;
  endpoint: string;
  vlan: string;
  state: CabinetState;
}
export interface CabinetReport {
  hostname: string;
  site: string;
  location: string;
  rack: string;
  hardware: string;
  managementIp: string;
  createdAt: Date;
  rows: CabinetRow[];
}

type Room = NonNullable<NonNullable<CabinetSwitch['rack']>['room']>;
const join = (parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ');
function roomLabel(room: Room | null | undefined, origin: Room | null | undefined): string {
  if (!room) return 'Nicht erfasst';
  // Include the remote building/site when the connection leaves this building.
  return join([
    room.floor.building.id !== origin?.floor.building.id
      ? join([room.floor.building.site.name, room.floor.building.name])
      : null,
    room.floor.name,
    room.name,
  ]);
}

export function buildCabinetReport(sw: CabinetSwitch, createdAt = new Date()): CabinetReport {
  const origin = sw.rack?.room;
  const special = (p: CabinetSwitch['ports'][number]) =>
    Number(sw.kind === 'SD_RED' ? p.name.startsWith('WAN') : p.medium === 'SFP');
  const ports = [...sw.ports].sort(
    (a, b) => special(a) - special(b) || a.name.localeCompare(b.name, 'de', { numeric: true }) || a.id - b.id,
  );
  const rows = ports.map((p): CabinetRow => {
    const panel = p.patchPanelPort;
    const remote = panel?.linkedPanelPort ?? panel?.linkedFromPanelPort;
    const outlet = panel?.outlet ?? remote?.outlet;
    const peer = p.linkedPort ?? p.linkedFrom ?? remote?.switchPort;
    const connected = Boolean(panel || peer || p.device);
    const missing = (!connected && !['FREE', 'RESERVED'].includes(p.status)) || Boolean(panel && !outlet && !peer && p.status !== 'PATCHED');
    const conflict = p.status === 'FREE' && connected;
    const state: CabinetState =
      p.status === 'ERROR'
        ? 'Fehler'
        : missing || conflict || outlet?.defective
          ? 'Prüfen'
          : p.status === 'RESERVED'
            ? 'Reserviert'
            : peer || p.status === 'UPLINK'
              ? 'Uplink'
              : p.status === 'PATCHED'
                ? 'Gepatcht'
              : connected
                ? 'Belegt'
                : 'Frei';
    const endpoint = [
      ...(peer ? [peer.switch.hostname + ' / ' + peer.name] : []),
      ...(p.device ? [p.device.name] : []),
      ...(outlet?.devices.map((d) => d.name) ?? []),
      ...(p.status === 'PATCHED' ? ['Ohne Endgerät'] : []),
      ...(p.description ? ['Notiz: ' + p.description] : []),
      ...(missing ? ['Zuordnung vor Ort prüfen'] : []),
      ...(conflict ? ['Status Frei trotz dokumentierter Verbindung'] : []),
      ...(outlet?.defective ? ['Dose als defekt markiert'] : []),
    ];
    const room = outlet?.room ?? p.device?.room ?? peer?.switch.rack?.room;
    const tagged = [...new Set(p.taggedVlans.map((v) => v.vlan.vlanId))].sort((a, b) => a - b);
    return {
      port: p.name,
      patch: panel
        ? [panel, ...(remote ? [remote] : [])].map((pp) => pp.patchPanel.name + ' / ' + pp.number).join(' > ')
        : peer || p.device
          ? 'Direkt'
          : missing
            ? 'Nicht erfasst'
            : '-',
      outlet: outlet?.label ?? (panel && !peer ? 'Nicht erfasst' : '-'),
      room: room ? roomLabel(room, origin) : connected || missing ? 'Nicht erfasst' : '-',
      endpoint: endpoint.join('\n') || '-',
      vlan:
        [
          (p.mode === 'TRUNK' ? 'Trunk: ' : '') +
            (p.vlan ? p.vlan.vlanId + ' U' : p.mode === 'TRUNK' ? 'U nicht erfasst' : ''),
          tagged.length ? tagged.join(', ') + ' T' : '',
        ]
          .filter(Boolean)
          .join('\n') || '-',
      state,
    };
  });
  return {
    hostname: sw.hostname,
    site: origin ? join([origin.floor.building.site.name, origin.floor.building.name]) : 'Standort nicht erfasst',
    location: origin ? join([origin.floor.name, origin.name]) : 'Raum nicht erfasst',
    rack: join([
      sw.rack?.name ?? 'Schrank nicht erfasst',
      sw.rackPosition != null
        ? 'HE ' + sw.rackPosition + (sw.rackUnits > 1 ? ' - ' + (sw.rackPosition + sw.rackUnits - 1) : '')
        : null,
    ]),
    hardware: join([sw.vendor, sw.model]) || (sw.kind === 'SD_RED' ? 'SD-RED' : 'Switch'),
    managementIp: sw.managementIp ?? 'Nicht erfasst',
    createdAt,
    rows,
  };
}
