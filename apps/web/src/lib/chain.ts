import { discoveryLabel, isDiscovered } from './discovery';
import { createElement, type ReactNode } from 'react';
import SettingsEthernetIcon from '@mui/icons-material/SettingsEthernet';
import LinkIcon from '@mui/icons-material/Link';
import DevicesIcon from '@mui/icons-material/Devices';
import SettingsInputComponentIcon from '@mui/icons-material/SettingsInputComponent';
import SettingsInputHdmiIcon from '@mui/icons-material/SettingsInputHdmi';
import CableIcon from '@mui/icons-material/Cable';
import { connectionColors, connectionLabels, portConnection } from './connectionStatus';
import { vlanText } from './format';
import { labelDeviceType } from './labels';
import type { Device, Outlet, PatchPanelPort, Port } from '../types';

/**
 * Einheitliche Verbindungskette für Switch-Port, Patchfeld-Port, Datendose und
 * Endgerät. Alle Ketten
 * - listen ALLE Geräte einer Dose,
 * - zeigen getaggte VLANs (über `vlanText`),
 * - enthalten eine Patchfeld-Strecke (`linkedPanelPort`, z. B. LWL) und
 * - verlinken jeden Schritt (`to`), auch den Patchfeld-Schritt (direkt auf den Port, `panelPortPath`).
 *
 * Icons sind MUI-Icons (themebar, für Screenreader neutral) statt Emoji.
 */
export interface ChainStep {
  icon: ReactNode;
  label: string;
  value: string;
  sub?: string;
  /** Farbmarkierung (z. B. Port-Status). */
  color?: string;
  /** Ziel-Route – rendert den Schritt als Link (Tastatur/neuer Tab). */
  to?: string;
  /** Alternativ zu `to` (ältere Aufrufer). */
  onClick?: () => void;
  /** True für den Schritt, von dem aus die Kette betrachtet wird. */
  current?: boolean;
  /** Gleichrangige Geräte an derselben Dose; keine erfundene Durchschleifreihenfolge. */
  members?: ChainStep[];
}

export const chainIcons = {
  port: createElement(SettingsEthernetIcon, { fontSize: 'small' }),
  uplink: createElement(LinkIcon, { fontSize: 'small' }),
  device: createElement(DevicesIcon, { fontSize: 'small' }),
  panel: createElement(SettingsInputComponentIcon, { fontSize: 'small' }),
  link: createElement(CableIcon, { fontSize: 'small' }),
  outlet: createElement(SettingsInputHdmiIcon, { fontSize: 'small' }),
};

type SwitchRef = { id: number; hostname: string } | null | undefined;
type PanelRef = { id: number; name: string; medium?: string | null } | null | undefined;

/** Route eines Switch-Ports (öffnet den Port-Drawer über `?port=`). */
export const portPath = (switchId: number, portId: number) => `/switches/${switchId}?port=${portId}`;

/**
 * Deep-Link auf einen Patchfeld-Port. ACHTUNG, bewusst anders als beim Switch:
 * `?port=` meint hier die PORTNUMMER (steht auf dem Etikett, je Patchfeld
 * eindeutig), beim Switch dagegen die Port-ID (siehe `portPath`).
 */
export const panelPortPath = (panelId: number, portNumber: number) => `/patchpanels/${panelId}?port=${portNumber}`;

function portStep(
  port: Pick<Port, 'id' | 'name' | 'status' | 'vlan' | 'taggedVlans' | 'switchId' | 'connectionStatus'>,
  sw: SwitchRef,
  opts?: { direct?: boolean; current?: boolean },
): ChainStep {
  const vlanTxt = vlanText(port);
  const switchId = sw?.id ?? port.switchId;
  return {
    icon: chainIcons.port,
    label: opts?.direct ? 'Switch-Port (direkt)' : 'Switch-Port',
    value: `${sw?.hostname ?? 'Switch'} ${port.name}`,
    sub: `${connectionLabels[portConnection(port).state]}${vlanTxt ? ` · VLAN ${vlanTxt}` : ''}`,
    color: connectionColors[portConnection(port).state],
    to: switchId != null ? portPath(switchId, port.id) : undefined,
    current: opts?.current,
  };
}

function panelStep(
  pp: Pick<PatchPanelPort, 'number' | 'patchPanelId'> & { patchPanel?: PanelRef },
  fallback?: PanelRef,
  current?: boolean,
): ChainStep {
  const panel = pp.patchPanel ?? fallback;
  const panelId = panel?.id ?? pp.patchPanelId;
  return {
    icon: chainIcons.panel,
    label: 'Patchfeld',
    value: `${panel?.name ?? 'Patchfeld'} · Port ${pp.number}`,
    sub: panel?.medium === 'FIBER' ? 'Glasfaser' : undefined,
    to: panelId != null ? panelPortPath(panelId, pp.number) : undefined,
    current,
  };
}

function linkStep(lp: NonNullable<PatchPanelPort['linkedPanelPort']>): ChainStep {
  const panelId = lp.patchPanel?.id ?? lp.patchPanelId;
  return {
    icon: chainIcons.link,
    label: 'Strecke (Patchfeld)',
    value: `${lp.patchPanel?.name ?? 'Patchfeld'} · Port ${lp.number}`,
    sub: lp.patchPanel?.medium === 'FIBER' ? 'Glasfaser' : undefined,
    to: panelId != null ? panelPortPath(panelId, lp.number) : undefined,
  };
}

function outletStep(outlet: Pick<Outlet, 'id' | 'label' | 'room' | 'defective' | 'devices'>, current?: boolean): ChainStep {
  return {
    icon: chainIcons.outlet,
    label: 'Datendose',
    value: outlet.label,
    sub: [outlet.room?.name, outlet.defective ? 'defekt' : null,
      (outlet.devices?.length ?? 0) > 1 ? `${outlet.devices!.length} Geräte · geteilt` : null].filter(Boolean).join(' · ') || undefined,
    to: `/outlets/${outlet.id}`,
    current,
  };
}

function deviceStep(
  device: Pick<Device, 'id' | 'name' | 'type' | 'ipAddress'>,
  opts?: { direct?: boolean; current?: boolean },
): ChainStep {
  const type = labelDeviceType(device);
  return {
    icon: chainIcons.device,
    label: opts?.direct ? 'Endgerät (direkt)' : 'Endgerät',
    value: device.name,
    sub: [type, device.ipAddress].filter(Boolean).join(' · ') || undefined,
    to: `/devices/${device.id}`,
    current: opts?.current,
  };
}

function deviceSteps(outlet: Outlet, currentDeviceId?: number): ChainStep[] {
  const devices = outlet.devices ?? [];
  const members = devices.map((device) => deviceStep(device, { current: device.id === currentDeviceId }));
  return members.length < 2 ? members : [{
    icon: chainIcons.device,
    label: `Gemeinsam an Datendose ${outlet.label}`,
    value: `${members.length} Geräte · geteilt`,
    members,
  }];
}

/** Panel-Port → (Strecke) → Dose → Geräte (Richtung „zum Raum"). */
function downstreamFromPanelPort(pp: PatchPanelPort, panel?: PanelRef, current?: boolean): ChainStep[] {
  const steps: ChainStep[] = [panelStep(pp, panel, current)];
  const lp = pp.linkedPanelPort ?? pp.linkedFromPanelPort;
  if (lp) steps.push(linkStep(lp));
  // Die Dose hängt entweder direkt am Port oder am fernen Ende der Strecke.
  const outlet = pp.outlet ?? lp?.outlet;
  if (outlet) {
    steps.push(outletStep(outlet));
    steps.push(...deviceSteps(outlet));
  }
  return steps;
}

/** Panel-Port → (Strecke) → Switch-Port (Richtung „zum Switch"). */
function upstreamFromPanelPort(pp: PatchPanelPort, panel?: PanelRef, current?: boolean): ChainStep[] {
  const steps: ChainStep[] = [panelStep(pp, panel, current)];
  const lp = pp.linkedPanelPort ?? pp.linkedFromPanelPort;
  if (lp) steps.push(linkStep(lp));
  const sp = pp.switchPort ?? lp?.switchPort;
  if (sp) steps.push(portStep(sp, sp.switch));
  return steps;
}

/** Kette ab Switch-Port: Port → Uplink? → direktes Gerät? → Patchfeld → Strecke? → Dose → Geräte. */
export function chainFromPort(port: Port, sw: SwitchRef): ChainStep[] {
  const steps: ChainStep[] = [portStep(port, sw ?? port.switch, { current: true })];

  if (port.linkedPort || port.linkedFrom) {
    const peer = (port.linkedPort ?? port.linkedFrom)!;
    steps.push({
      icon: chainIcons.uplink,
      label: isDiscovered(port.linkDiscoverySource) ? `Uplink (${discoveryLabel(port.linkDiscoverySource)})` : 'Uplink',
      value: `${peer.switch?.hostname ?? 'Switch'} · ${peer.name}`,
      sub: 'Trunk/Uplink zum Nachbar-Switch',
      to: portPath(peer.switch?.id ?? peer.switchId, peer.id),
    });
  }

  if (port.device) steps.push(deviceStep(port.device, { direct: true }));

  if (port.patchPanelPort) steps.push(...downstreamFromPanelPort(port.patchPanelPort));
  return steps;
}

/** Kette ab Datendose: Geräte → Dose → Patchfeld → Strecke? → Switch-Port. */
export function chainFromOutlet(outlet: Outlet): ChainStep[] {
  const steps: ChainStep[] = [];
  steps.push(...deviceSteps(outlet));
  steps.push(outletStep(outlet, true));
  if (outlet.patchPanelPort) steps.push(...upstreamFromPanelPort(outlet.patchPanelPort));
  return steps;
}

/** Kette ab Endgerät: Gerät → direkter Switch-Port? → Dose → Patchfeld → Strecke? → Switch-Port. */
export function chainFromDevice(device: Device): ChainStep[] {
  const steps: ChainStep[] = (device.outlet?.devices?.length ?? 0) > 1 ?
    deviceSteps(device.outlet!, device.id) : [deviceStep(device, { current: true })];
  if (device.port) steps.push(portStep(device.port, device.port.switch, { direct: true }));
  if (device.outlet) {
    steps.push(outletStep(device.outlet));
    if (device.outlet.patchPanelPort) steps.push(...upstreamFromPanelPort(device.outlet.patchPanelPort));
  }
  return steps;
}

/** Kette ab Patchfeld-Port: Switch-Port → Patchfeld-Port → Strecke? → Dose → Geräte. */
export function chainFromPanelPort(pp: PatchPanelPort, panel?: PanelRef): ChainStep[] {
  const steps: ChainStep[] = [];
  const sp = pp.switchPort;
  if (sp) steps.push(portStep(sp, sp.switch));
  steps.push(...downstreamFromPanelPort(pp, panel, true));
  // Strecke ohne Dose am nahen Ende, aber Switch am fernen Ende: dort weitergehen.
  const lp = pp.linkedPanelPort ?? pp.linkedFromPanelPort;
  if (!sp && lp?.switchPort) steps.unshift(portStep(lp.switchPort, lp.switchPort.switch));
  return steps;
}
