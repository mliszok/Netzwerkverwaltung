import type { Prisma } from '@prisma/client';

/** Dokumentation, ausdrücklich kein Erreichbarkeits- oder SNMP-Status. */
export type ConnectionState =
  'CONNECTED' | 'PATCHED' | 'INCOMPLETE' | 'ERROR' | 'FREE' | 'UPLINK' | 'NOT_REQUIRED' | 'EXTERNAL';
export interface ConnectionStatus {
  state: ConnectionState;
  reason: string;
}
export const connectionStateLabels: Record<ConnectionState, string> = {
  CONNECTED: 'Bis Endgerät dokumentiert',
  PATCHED: 'Ohne Endgerät',
  INCOMPLETE: 'Strecke unvollständig',
  ERROR: 'Defekt / Konflikt',
  FREE: 'Laut Dokumentation frei',
  UPLINK: 'Trunk / Uplink',
  NOT_REQUIRED: 'Kein Kabelanschluss vorgesehen',
  EXTERNAL: 'Fremdnutzung',
};

const outletSelect = { defective: true, _count: { select: { devices: true } } } as const;
const panelEndSelect = {
  foreignUse: true,
  outlet: { select: outletSelect },
  switchPort: { select: { id: true } },
} as const;
/** Schlankes Feldset für dieselben Regeln in Port-, Switch- und Rackansicht. */
export const portConnectionSelect = {
  mode: true,
  linkedPortId: true,
  linkedFrom: { select: { id: true } },
  device: { select: { id: true } },
  equipmentEndpoint: {
    select: {
      connectionsA: { select: { id: true } },
      connectionsB: { select: { id: true } },
    },
  },
  patchPanelPort: {
    select: {
      ...panelEndSelect,
      linkedPanelPort: { select: panelEndSelect },
      linkedFromPanelPort: { select: panelEndSelect },
    },
  },
} satisfies Prisma.PortSelect;
export const portConnectionInclude = {
  linkedFrom: portConnectionSelect.linkedFrom,
  device: portConnectionSelect.device,
  equipmentEndpoint: portConnectionSelect.equipmentEndpoint,
  patchPanelPort: portConnectionSelect.patchPanelPort,
} satisfies Prisma.PortInclude;

const switchPortSelect = { id: true, name: true, switchId: true, linkActive: true, linkStatusAt: true } as const;
const upstreamEndSelect = { switchPort: { select: switchPortSelect } } as const;
export const deviceOutletConnectionSelect = {
  patchPanelPort: {
    select: {
      ...upstreamEndSelect,
      linkedPanelPort: { select: upstreamEndSelect },
      linkedFromPanelPort: { select: upstreamEndSelect },
    },
  },
} satisfies Prisma.OutletSelect;

/** Auch Netzwerkkabel der Vorlagen berücksichtigen, jedoch niemals Strom/KVM. */
export const deviceNetworkEndpointsSelect = {
  where: { category: 'NETWORK' },
  select: {
    connectionsA: { select: { b: { select: { port: { select: switchPortSelect } } } } },
    connectionsB: { select: { a: { select: { port: { select: switchPortSelect } } } } },
  },
} satisfies Prisma.EquipmentEndpointFindManyArgs;

export interface OutletEnd {
  defective?: boolean;
  devices?: readonly unknown[];
  _count?: { devices: number };
}
export interface SwitchPort {
  id: number;
  name?: string;
  switchId?: number;
  linkActive?: boolean | null;
  linkStatusAt?: Date | string | null;
}
export interface PanelEnd {
  foreignUse?: boolean;
  outlet?: OutletEnd | null;
  switchPort?: SwitchPort | null;
}
export interface Panel extends PanelEnd {
  linkedPanelPort?: PanelEnd | null;
  linkedFromPanelPort?: PanelEnd | null;
}
interface PortDocumentation {
  mode?: string;
  linkedPortId?: number | null;
  linkedFrom?: unknown;
  device?: unknown;
  equipmentEndpoint?: { connectionsA: readonly unknown[]; connectionsB: readonly unknown[] } | null;
  patchPanelPort?: Panel | null;
}

export function assessPort(port: PortDocumentation): ConnectionStatus {
  const panel = port.patchPanelPort;
  const ends = [panel, panel?.linkedPanelPort, panel?.linkedFromPanelPort];
  const outlets = ends.flatMap((end) => (end?.outlet ? [end.outlet] : []));
  const uplink = port.linkedPortId != null || !!port.linkedFrom;
  const infrastructure =
    !!port.equipmentEndpoint &&
    port.equipmentEndpoint.connectionsA.length + port.equipmentEndpoint.connectionsB.length > 0;
  // Legacy-Daten können trotz heutiger Schreibschutzregeln widersprüchlich sein.
  if ([!!panel, !!port.device, uplink].filter(Boolean).length > 1 || (infrastructure && (!!panel || !!port.device)))
    return { state: 'ERROR', reason: 'Mehrere sich ausschließende Verbindungen am selben Switch-Port dokumentiert.' };
  if (outlets.some((outlet) => outlet.defective))
    return { state: 'ERROR', reason: 'Eine Datendose in der dokumentierten Verbindung ist als defekt markiert.' };
  if (port.mode === 'TRUNK' || uplink || panel?.linkedPanelPort?.switchPort || panel?.linkedFromPanelPort?.switchPort)
    return { state: 'UPLINK', reason: 'Als Trunk/Uplink dokumentiert; keine Datendose erforderlich.' };
  if (
    port.device ||
    infrastructure ||
    outlets.some((outlet) => (outlet._count?.devices ?? outlet.devices?.length ?? 0) > 0)
  )
    return {
      state: 'CONNECTED',
      reason: port.device
        ? 'Endgerät direkt am Switch-Port dokumentiert.'
        : infrastructure
          ? 'Infrastrukturverbindung am Switch-Port dokumentiert.'
          : 'Verbindung vom Switch über die Verkabelung bis zum Endgerät dokumentiert.',
    };
  if (outlets.length) return { state: 'PATCHED', reason: 'Datendose erreicht, aber kein Endgerät zugeordnet.' };
  if (ends.some((end) => end?.foreignUse))
    return { state: 'EXTERNAL', reason: 'Fremdnutzung dokumentiert; keine interne Datendose erwartet.' };
  if (panel)
    return {
      state: 'INCOMPLETE',
      reason: 'Patchfeld verbunden, aber keine Datendose oder weiterführende Switch-Verbindung zugeordnet.',
    };
  return { state: 'FREE', reason: 'Laut Dokumentation frei; eine tatsächliche Belegung wurde nicht geprüft.' };
}

interface DeviceDocumentation {
  wiredConnectionExpected?: boolean;
  port?: SwitchPort | null;
  outlet?: (OutletEnd & { patchPanelPort?: Panel | null }) | null;
  equipmentProfile?: {
    values?: unknown;
    endpoints?: {
      connectionsA: { b: { port?: SwitchPort | null } }[];
      connectionsB: { a: { port?: SwitchPort | null } }[];
    }[];
  } | null;
}

export function assessDevice(device: DeviceDocumentation): ConnectionStatus {
  if (device.port && device.outlet)
    return { state: 'ERROR', reason: 'Direkter Switch-Port und Datendose gleichzeitig zugeordnet.' };
  if (device.outlet?.defective) return { state: 'ERROR', reason: 'Die zugeordnete Datendose ist als defekt markiert.' };
  if (deviceSwitchPorts(device).length)
    return {
      state: 'CONNECTED',
      reason: 'Vollständige Zuordnung zu einem Switch-Port dokumentiert. Dies ist keine Prüfung der Erreichbarkeit.',
    };
  if (device.outlet)
    return {
      state: 'INCOMPLETE',
      reason: device.outlet.patchPanelPort
        ? 'Datendose und Patchfeld zugeordnet, aber die Verbindung zum Switch fehlt.'
        : 'Datendose zugeordnet, aber die Verbindung zum Patchfeld und Switch fehlt.',
    };
  const values = device.equipmentProfile?.values;
  const virtual = values && typeof values === 'object' && 'mountMode' in values && values.mountMode === 'Virtuell';
  if (device.wiredConnectionExpected === false || virtual)
    return { state: 'NOT_REQUIRED', reason: 'Für dieses Gerät ist kein kabelgebundener Anschluss vorgesehen.' };
  return { state: 'FREE', reason: 'Kein kabelgebundener Anschluss dokumentiert.' };
}

export function deviceSwitchPorts(device: DeviceDocumentation): SwitchPort[] {
  const pp = device.outlet?.patchPanelPort;
  const ports = [
    device.port,
    pp?.switchPort,
    pp?.linkedPanelPort?.switchPort,
    pp?.linkedFromPanelPort?.switchPort,
    ...(device.equipmentProfile?.endpoints ?? []).flatMap((endpoint) => [
      ...endpoint.connectionsA.map((connection) => connection.b.port),
      ...endpoint.connectionsB.map((connection) => connection.a.port),
    ]),
  ].filter((port): port is SwitchPort => !!port);
  return [...new Map(ports.map((port) => [port.id, port])).values()];
}

export function withDeviceConnection<T extends DeviceDocumentation>(device: T) {
  const connectionStatus = assessDevice(device);
  return {
    ...device,
    connectionStatus,
    connectionPorts: deviceSwitchPorts(device),
    ...(device.port ? { port: { ...device.port, connectionStatus } } : {}),
    ...(device.outlet ? { outlet: withOutletConnection(device.outlet) } : {}),
  };
}
export function withPortConnection<T extends PortDocumentation>(port: T) {
  return { ...port, connectionStatus: assessPort(port) };
}
export function assessPanel(panel: Panel): ConnectionStatus {
  const remote = panel.linkedPanelPort ?? panel.linkedFromPanelPort;
  const source = panel.switchPort ?? remote?.switchPort;
  const root = panel.switchPort ? panel : remote ? { ...remote, linkedPanelPort: panel } : panel;
  if (source) return assessPort({ ...source, patchPanelPort: root });
  if ([panel.outlet, remote?.outlet].some((outlet) => outlet?.defective))
    return { state: 'ERROR', reason: 'Eine Datendose in der dokumentierten Verbindung ist als defekt markiert.' };
  if (panel.foreignUse || remote?.foreignUse) return { state: 'EXTERNAL', reason: 'Fremdnutzung dokumentiert.' };
  if (panel.outlet || remote)
    return { state: 'INCOMPLETE', reason: 'Verkabelung teilweise dokumentiert, aber die Verbindung zum Switch fehlt.' };
  return { state: 'FREE', reason: 'Laut Dokumentation frei.' };
}
export function withPanelConnection<T extends Panel>(panel: T) {
  const connectionStatus = assessPanel(panel);
  const decorate = <P extends PanelEnd>(end: P) => ({
    ...end,
    ...(end.switchPort ? { switchPort: { ...end.switchPort, connectionStatus } } : {}),
  });
  return {
    ...decorate(panel),
    connectionStatus,
    ...(panel.linkedPanelPort ? { linkedPanelPort: decorate(panel.linkedPanelPort) } : {}),
    ...(panel.linkedFromPanelPort ? { linkedFromPanelPort: decorate(panel.linkedFromPanelPort) } : {}),
  };
}
export function withOutletConnection<T extends OutletEnd & { patchPanelPort?: Panel | null }>(outlet: T) {
  const { patchPanelPort: panel, ...outletEnd } = outlet;
  const unused = !panel && !outlet.defective && !(outlet._count?.devices ?? outlet.devices?.length ?? 0);
  const connectionStatus: ConnectionStatus = unused
    ? { state: 'FREE', reason: 'Datendose ohne dokumentierte Patchfeld- oder Gerätezuordnung.' }
    : assessPanel({ ...panel, outlet });
  return {
    ...outlet,
    connectionStatus,
    ...(panel ? { patchPanelPort: withPanelConnection({ ...panel, outlet: outletEnd }) } : {}),
  };
}
export function summarizeConnections(ports: PortDocumentation[]) {
  const counts: Partial<Record<ConnectionState, number>> = {};
  for (const port of ports) {
    const state = assessPort(port).state;
    counts[state] = (counts[state] ?? 0) + 1;
  }
  return counts;
}
