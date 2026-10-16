import { deviceTypeInclude, outletDeviceSelect } from '../outlets/outlet-device.select';

const peerPanelInclude = {
  patchPanel: { select: { id: true, name: true, medium: true } },
  switchPort: { select: { id: true, name: true, switchId: true, switch: { select: { id: true, hostname: true } } } },
  outlet: { include: { room: true, devices: { select: outletDeviceSelect } } },
} as const;

// Vollständige Verbindungskette eines Switch-Ports für Detailansichten
// (Port -> Patchfeld-Port -> Dose -> Raum/Standort -> Geräte). Wird von den
// Ports- und Switches-Endpunkten gemeinsam genutzt (eine Definition, damit
// beide Antworten dieselbe Struktur haben).
const equipmentPeerInclude = {
  profile: { select: { id: true, switch: { select: { hostname: true } }, rackDevice: { select: { name: true } }, device: { select: { name: true } } } },
} as const;
export const portChainInclude = {
  equipmentEndpoint: { include: {
    connectionsA: { include: { b: { include: equipmentPeerInclude } } },
    connectionsB: { include: { a: { include: equipmentPeerInclude } } },
  } },
  switch: { select: { id: true, hostname: true } },
  vlan: true,
  taggedVlans: { include: { vlan: true } },
  device: { include: deviceTypeInclude },
  // Switch<->Switch-Uplink (Topologie): Gegen-Port inkl. dessen Switch.
  linkedPort: { include: { switch: { select: { id: true, hostname: true } } } },
  linkedFrom: { select: { id: true, name: true, switchId: true, switch: { select: { id: true, hostname: true } } } },
  patchPanelPort: {
    include: {
      patchPanel: true,
      outlet: {
        include: {
          room: { include: { floor: { include: { building: { include: { site: true } } } } } },
          devices: { include: deviceTypeInclude },
        },
      },
      // Physische Strecke (z.B. LWL) zum Gegen-Patchfeld, damit gebäudeübergreifende
      // Ketten auch vom Switch aus sichtbar sind.
      linkedPanelPort: { include: peerPanelInclude },
      linkedFromPanelPort: { include: peerPanelInclude },
    },
  },
} as const;
