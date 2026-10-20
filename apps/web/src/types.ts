// Gemeinsame Typdefinitionen, abgeleitet vom Prisma-Schema des Backends.

export type Role = 'ADMIN' | 'TECHNICIAN' | 'READER' | 'SITE_ADMIN' | 'AUDITOR' | 'EXPORTER';
export type PortMode = 'ACCESS' | 'TRUNK';
export type PortStatus = 'ACTIVE' | 'FREE' | 'PATCHED' | 'RESERVED' | 'ERROR' | 'UPLINK';
export type PortMedium = 'COPPER' | 'SFP';
export type ConnectionState = 'CONNECTED' | 'PATCHED' | 'INCOMPLETE' | 'ERROR' | 'FREE' | 'UPLINK' | 'NOT_REQUIRED' | 'EXTERNAL';
export interface ConnectionStatus { state: ConnectionState; reason: string }
export type ConnectionSummary = Partial<Record<ConnectionState, number>>;
export type DeviceType =
  'PC' | 'NOTEBOOK' | 'PRINTER' | 'PHONE' | 'ACCESS_POINT' | 'CAMERA' | 'SERVER' | 'NAS' | 'IOT' | 'OTHER';
export type DeviceStatus = 'PLANNED' | 'ACTIVE' | 'SPARE' | 'MAINTENANCE' | 'DEFECTIVE' | 'REPLACED' | 'RETIRED';

export interface Tenant {
  id: number;
  name: string;
  patchPlanningEnabled: boolean;
  changeApprovalEnabled?: boolean;
  // Zeitgesteuerter Topologie-Scan (SNMP/LLDP); Intervall in Stunden (1–168).
  // `topologyScanLastRun` setzt ausschließlich der Planer im Backend.
  topologyScanEnabled?: boolean;
  topologyScanInterval?: number;
  topologyScanLastRun?: string | null;
  _count?: {
    sites: number;
    buildings: number;
    floors: number;
    rooms: number;
    racks: number;
    vlans: number;
    switches: number;
    patchPanels: number;
    outlets: number;
    devices: number;
    users: number;
  };
}

export interface User {
  managedSiteIds?: number[];
  id: number;
  email: string;
  name: string;
  role: Role;
  tenants?: { id: number; name: string }[];
  defaultTenantId?: number | null;
}

export interface Vlan {
  id: number;
  vlanId: number;
  name: string;
  color: string;
  description?: string | null;
  _count?: { ports: number; taggedPorts?: number };
}

// Reichhaltige VLAN-Detailansicht (betroffene Ports, Subnetze, Endgeräte).
export interface VlanDetailPort {
  connectionStatus?: ConnectionStatus;
  id: number;
  name: string;
  status: PortStatus;
  mode: PortMode;
  switch?: { id: number; hostname: string };
  device?: { id: number; name: string; type: DeviceType; ipAddress?: string | null } | null;
}
export interface VlanDetail extends Vlan {
  ports: VlanDetailPort[];
  taggedPorts: { portId: number; port: VlanDetailPort }[];
  subnets: Subnet[];
}

// IP-Adressverwaltung (IPAM)
export interface Subnet {
  id: number;
  name: string;
  cidr: string;
  gateway?: string | null;
  description?: string | null;
  vlanId?: number | null;
  vlan?: Vlan | null;
  valid?: boolean;
  usableHosts?: number;
  usedCount?: number;
  freeCount?: number;
}
export interface SubnetAddress {
  ip: string;
  kind: 'switch' | 'device' | 'rackdevice' | 'reservation';
  id: number;
  label: string;
}
export interface SubnetDetail extends Subnet {
  used: SubnetAddress[];
  conflicts: { ip: string; owners: SubnetAddress[] }[];
}

// Erreichbarkeits-Check (TCP)
export interface ReachabilityResult {
  id: number;
  hostname: string;
  host: string;
  reachable: boolean;
  latencyMs?: number;
  port?: number;
}

// CSV-Import-Ergebnis (alle Import-Endpunkte). `line` 0 = Meldung für den ganzen Lauf
// (z. B. abgebrochene Transaktion).
export interface ImportMessage {
  line: number;
  message: string;
}
export interface ImportResult {
  updated?: number;
  skipped?: number;
  total: number;
  created: number;
  dryRun?: boolean;
  errors: ImportMessage[];
  warnings: ImportMessage[];
  /** Audit-Kennungen der angelegten/geänderten Objekte („device:12", „outlet:7", „port:345"). */
  auditIds?: string[];
  /** Nur Verbindungs-Import: dabei neu angelegte Datendosen. */
  createdOutlets?: number;
}

// Antwort von GET /ipam/lookup?ip=… (Subnetz-Erkennung + Konflikte für ein IP-Feld).
export interface IpamLookup {
  subnet: { id: number; name: string; cidr: string; vlanId?: number | null } | null;
  conflicts: { kind: 'device' | 'switch' | 'rackdevice' | 'reservation'; id: number; name: string }[];
}

// Antwort der Sammel-Endpunkte (PATCH /devices/bulk, /ports/bulk, /vlans/bulk).
export interface BulkUpdateResult {
  updated: number;
  ids: number[];
}

export interface Site {
  id: number;
  name: string;
  address?: string | null;
  sortOrder?: number;
  _count?: { buildings: number };
  buildings?: Building[];
}
export interface Building {
  id: number;
  name: string;
  siteId: number;
  site?: Site;
  floors?: Floor[];
  _count?: { floors: number };
}
export interface Floor {
  id: number;
  name: string;
  level?: number | null;
  buildingId: number;
  building?: Building;
  rooms?: Room[];
  _count?: { rooms: number };
}
export interface Room {
  id: number;
  name: string;
  description?: string | null;
  floorId: number;
  floor?: Floor;
  // Inhalte (nur in der Raum-Detailansicht GET /rooms/:id geladen)
  racks?: Rack[];
  outlets?: Outlet[];
  devices?: Device[];
  _count?: { outlets: number; devices: number; racks: number };
}

export interface Rack {
  connectionSummary?: ConnectionSummary;
  id: number;
  name: string;
  heightUnits: number;
  description?: string | null;
  roomId?: number | null;
  room?: Room;
  switches?: SwitchModel[];
  patchPanels?: PatchPanel[];
  rackDevices?: RackDevice[];
  deviceMounts?: { id: number; deviceId: number; device: Device; type: { name: string; color: string }; rackPosition: number | null; rackUnits: number }[];
  // Nur Metadaten (Bilddaten werden separat über /racks/:id/photo geladen).
  photoRevision?: number;
  photoChanges?: { createdAt: string }[];
  activePhotoId?: number | null;
  photo?: RackPhoto | null;
  _count?: { switches: number; patchPanels: number };
}

export interface RackPhoto {
  id: number;
  updatedAt: string;
  uploadedAt: string;
  capturedAt?: string | null;
  uploadedByName?: string | null;
  comment?: string | null;
  baselineRevision?: number | null;
  checkedRevision?: number | null;
  checkedAt?: string | null;
  checkedByName?: string | null;
  checks?: { id: number; revision: number; checkedAt: string; checkedByName?: string | null; note?: string | null }[];
}
export interface RackPhotoChange {
  id: number;
  revision: number;
  objectType: string;
  objectId: number;
  objectName: string;
  action: string;
  oldValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
  createdAt: string;
}

export interface RackDeviceCategory {
  id: number;
  name: string;
  color: string;
  isBuiltin?: boolean;
  _count?: { devices: number };
}
export interface RackDevice {
  equipmentProfile?: { id: number } | null;
  id: number;
  name: string;
  categoryId: number;
  category?: RackDeviceCategory;
  rackId?: number | null;
  rackPosition?: number | null;
  rackUnits: number;
  managementIp?: string | null;
  serialNumber?: string | null;
  description?: string | null;
}

export type NodeKind = 'SWITCH' | 'SD_RED' | 'CUSTOM';

export interface SwitchModel {
  connectionSummary?: ConnectionSummary;
  displayName?: string | null;
  equipmentProfile?: { id: number; type: { name: string; icon: string; color: string; capabilities: { snmp: boolean; vlans: boolean; lldp: boolean } } } | null;
  id: number;
  kind?: NodeKind;
  hostname: string;
  vendor?: string | null;
  model?: string | null;
  managementIp?: string | null;
  serialNumber?: string | null;
  firmware?: string | null;
  rackId?: number | null;
  rackPosition?: number | null;
  rackUnits: number;
  portCount: number;
  // Anzahl der als SFP markierten Ports (abgeleitet, nur in der Liste geliefert).
  sfpPortCount?: number;
  description?: string | null;
  rack?: Rack;
  ports?: Port[];
  _count?: { ports: number };
}

export interface Port {
  connectionStatus?: ConnectionStatus;
  equipmentEndpoint?: { connectionsA: { b: { name: string; profileId: number; profile: { switch?: { hostname: string } | null; rackDevice?: { name: string } | null; device?: { name: string } | null } } }[]; connectionsB: { a: { name: string; profileId: number; profile: { switch?: { hostname: string } | null; rackDevice?: { name: string } | null; device?: { name: string } | null } } }[] } | null;
  updatedAt?: string;
  id: number;
  name: string;
  description?: string | null;
  mode: PortMode;
  status: PortStatus;
  medium?: PortMedium;
  speed?: string | null;
  duplex?: string | null;
  macAddresses: string[];
  switchId: number;
  switch?: { id: number; hostname: string };
  vlanId?: number | null;
  vlan?: Vlan | null;
  taggedVlans?: { vlan: Vlan }[];
  patchPanelPortId?: number | null;
  patchPanelPort?: PatchPanelPort | null;
  device?: Device | null;
  // Betriebsstatus aus SNMP (ifOperStatus): true=Link aktiv, false=kein Link, null=unbekannt.
  linkActive?: boolean | null;
  linkStatusAt?: string | null;
  // Switch-zu-Switch-Uplink (Topologie)
  linkedPortId?: number | null;
  linkDiscoverySource?: string | null;
  linkedPort?: { id: number; name: string; switchId: number; switch?: { id: number; hostname: string } } | null;
  linkedFrom?: Port['linkedPort'];
}

// SNMP-Status ohne Secrets (nur ob ein Secret hinterlegt ist).
export interface SnmpStatus {
  version: 'v2c' | 'v3' | null;
  port: number;
  securityName: string | null;
  authProto: string | null;
  privProto: string | null;
  hasCommunity: boolean;
  hasAuthKey: boolean;
  hasPrivKey: boolean;
}

// Antwort von GET /switches/:id/snmp: Erben-Flag + effektive Quelle + eigene/Mandanten-Daten.
export interface SwitchSnmpConfig {
  inherit: boolean;
  effectiveSource: 'tenant' | 'switch' | 'none';
  effective: SnmpStatus;
  own: SnmpStatus;
  tenantDefault: SnmpStatus;
}

// Automatische Topologieerkennung
export interface NeighborLink {
  id: number;
  source?: 'LLDP' | 'CDP' | 'LLDP_CDP';
  localSwitchId: number;
  localSwitch?: { id: number; hostname: string };
  localPortId: number | null;
  localPort?: { id: number; name: string } | null;
  localPortName: string | null;
  remoteChassisId: string | null;
  remoteSysName: string | null;
  remotePortId: string | null;
  remoteMgmtIp: string | null;
  matchedSwitchId: number | null;
  matchedSwitch?: { id: number; hostname: string } | null;
  matchState: 'MATCHED' | 'UNKNOWN_DEVICE' | 'AMBIGUOUS' | 'CONFLICT';
  reviewState: 'PENDING' | 'CONFIRMED';
}
export interface TopologyScan {
  id: number;
  startedAt: string;
  finishedAt: string | null;
  status: 'RUNNING' | 'DONE' | 'FAILED';
  source: string;
  summary?: {
    switchesScanned: number;
    linksFound: number;
    errors: { switchId: number; hostname: string; error: string }[];
    /** true = zeitgesteuerter Lauf (kein Benutzer hat ihn ausgelöst). */
    automatic?: boolean;
    /** Kennzahlen des Soll/Ist-Abgleichs direkt nach diesem Lauf. */
    drift?: { undocumented: number; missing: number; unknownNeighbors: number };
  } | null;
  links?: NeighborLink[];
}
export interface TopologyGraph {
  nodes: { id: number; hostname: string; model: string | null; managementIp: string | null; rack?: { id: number; name: string; room?: { floor: { building: { name: string; site: { name: string } } } } | null } | null }[];
  edges: { aSwitchId: number; aPort: string; bSwitchId: number; bPort: string; source: string | null }[];
}
// Soll/Ist-Abweichungsreport (letzter Scan vs. dokumentierte Uplinks)
export interface TopologyDrift {
  scan: { id: number; startedAt: string; finishedAt: string | null; status: string } | null;
  coverage: {
    switchesScanned: number;
    documentedUplinks: number;
    uncoveredUplinks: number;
    errors: { hostname: string; error: string }[];
  };
  inSync: number;
  undocumented: {
    kind: 'MISSING_IN_DOC' | 'MISMATCH';
    neighborLinkId: number;
    localSwitchId: number;
    localSwitch: string;
    localPortId: number | null;
    localPortName: string | null;
    remoteSwitchId: number;
    remoteSwitch: string;
    documentedRemoteSwitch: string | null;
  }[];
  missing: {
    aSwitchId: number;
    aSwitch: string;
    aPortName: string;
    aScanned: boolean;
    bSwitchId: number;
    bSwitch: string;
    bPortName: string;
    bScanned: boolean;
  }[];
  unknownNeighbors: {
    neighborLinkId: number;
    localSwitchId: number;
    localSwitch: string;
    localPortName: string | null;
    remoteSysName: string | null;
    remoteMgmtIp: string | null;
    remotePortId: string | null;
  }[];
}

export type PatchPanelMedium = 'COPPER' | 'FIBER';
export interface PatchPanel {
  id: number;
  name: string;
  description?: string | null;
  medium?: PatchPanelMedium;
  rackId?: number | null;
  rack?: Rack | null;
  rackPosition?: number | null;
  rackUnits: number;
  portCount: number;
  ports?: PatchPanelPort[];
  _count?: { ports: number };
}
export interface PatchPanelPort {
  connectionStatus?: ConnectionStatus;
  id: number;
  number: number;
  patchPanelId: number;
  patchPanel?: PatchPanel;
  switchPort?: Port | null;
  outletId?: number | null;
  outlet?: Outlet | null;
  note?: string | null;
  color?: string | null;
  // Fremdnutzung: nur Fremdfarbe + graue Schraffur anzeigen (Belegungsstatus tritt zurück).
  foreignUse?: boolean;
  // Physische Strecke (z.B. LWL) zu einem anderen Patchfeld-Port.
  linkedPanelPortId?: number | null;
  linkedPanelPort?: (PatchPanelPort & { patchPanel?: Pick<PatchPanel, 'id' | 'name' | 'medium'> }) | null;
  linkedFromPanelPort?: PatchPanelPort | null;
}

export interface Outlet {
  connectionStatus?: ConnectionStatus;
  id: number;
  label: string;
  description?: string | null;
  defective: boolean;
  roomId?: number | null;
  // Standortkette: in der Liste GET /outlets schlank (Raum/Etage/Gebäude/Standort nur mit
  // id, name, Fremdschlüssel, level bzw. sortOrder), in GET /outlets/:id vollständig.
  room?: Room | null;
  // Liste: Kurzreferenz { id, name, type, status, ipAddress, macAddress }; Detail: vollständig.
  devices?: Device[];
  // Liste: nur { id, number, patchPanelId, patchPanel: { id, name } } – ohne switchPort,
  // linkedPanelPort und weitere Patchfeld-Felder. Die volle Kette liefert GET /outlets/:id.
  patchPanelPort?: PatchPanelPort | null;
}

// Kurzreferenz auf den direkt angeschlossenen Switch-Port (Listenantwort GET /devices).
export interface DevicePortRef {
  id: number;
  name: string;
  switch: { id: number; hostname: string };
}

// Kurzreferenz auf ein anderes Gerät (Nachfolger / ersetzte Geräte).
export interface DeviceRef {
  id: number;
  name: string;
  type?: DeviceType;
  status: DeviceStatus;
}
export interface Device {
  wiredConnectionExpected?: boolean;
  connectionStatus?: ConnectionStatus;
  connectionPorts?: { id: number; name?: string; switchId?: number; linkActive?: boolean | null; linkStatusAt?: string | null }[];
  equipmentProfile?: { id: number; typeId: number; type: import('./components/equipment/types').EquipmentType; values: Record<string, unknown>; updatedAt: string; rackId: number | null; rackPosition: number | null; rackUnits: number; rack?: Pick<Rack, 'id' | 'name'> | null } | null;
  updatedAt?: string;
  id: number;
  name: string;
  type: DeviceType;
  status: DeviceStatus;
  ipAddress?: string | null;
  macAddress?: string | null;
  roomId?: number | null;
  // Standortkette: in der Liste GET /devices schlank (nur id, name, Fremdschlüssel,
  // level bzw. sortOrder), in GET /devices/:id vollständig.
  room?: Room | null;
  outletId?: number | null;
  // Liste: Kurzreferenz inkl. zugeordneter Geräte für die Belegungsanzeige;
  // Detail: zusätzlich inkl. Patchfeld-Kette.
  outlet?: Outlet | null;
  portId?: number | null;
  // Direkter Switch-Port-Anschluss. In GET /devices/:id vollständig (inkl. VLANs),
  // in der Liste GET /devices nur als Kurzreferenz { id, name, switch } gefüllt (s. DevicePortRef).
  port?: Port | null;
  // Lifecycle-/Inventar-Felder
  serialNumber?: string | null;
  commissionedAt?: string | null;
  decommissionedAt?: string | null;
  warrantyUntil?: string | null;
  replacedById?: number | null;
  replacedBy?: DeviceRef | null;
  replaces?: DeviceRef[];
}

// IP-Reservierung (fest vorgemerkte Adresse); conflictWith = Name eines
// Switch/Geräts, das dieselbe IP bereits belegt (nur in der Listenantwort).
export interface IpReservation {
  macAddress?: string | null;
  id: number;
  ipAddress: string;
  hostname?: string | null;
  description?: string | null;
  conflictWith?: string | null;
}

export type SearchResultType =
  | 'equipment'
  | 'switch'
  | 'port'
  | 'vlan'
  | 'room'
  | 'outlet'
  | 'patchpanel'
  | 'device'
  | 'rack'
  | 'subnet'
  | 'reservation'
  | 'rackdevice'
  | 'building'
  | 'floor';
export interface SearchResult {
  type: SearchResultType;
  id: number;
  parentId?: number;
  title: string;
  subtitle: string;
  /** Ziel-Route in der Oberfläche (vom Backend geliefert, z. B. `/racks/12`). */
  path?: string;
}

export interface DashboardStats {
  customNodes: number;
  sites: number;
  racks: number;
  switches: number;
  sdReds: number;
  ports: number;
  usedPorts: number;
  freePorts: number;
  copperPorts: number;
  sfpPorts: number;
  linkUp: number;
  linkDown: number;
  vlans: number;
  outlets: number;
  patchPanels: number;
  devices: number;
  errors: number;
  defectiveOutlets: number;
  recentChanges: AuditEntry[];
}

export interface AuditEntry {
  id: number;
  objectType: string;
  objectId: string;
  action: string;
  oldValue?: unknown;
  newValue?: unknown;
  createdAt: string;
  user?: { name: string } | null;
}

export interface ConsistencyReport {
  count: number;
  issues: { type: string; message: string; objectType: string; objectId: number; link?: string; siteId?: number | null; siteName?: string | null }[];
}

export type PatchPlanStatus = 'DRAFT' | 'APPROVED' | 'IMPLEMENTED';
export type PatchPlanAction = 'CONNECT' | 'DISCONNECT';

// Position eines Patchplans. GET /patchplans/:id liefert je Position die AKTUELLE Belegung:
// - switchPort.patchPanelPort (inkl. patchPanel) und switchPort.device = derzeitige Gegenstelle des Switch-Ports
// - patchPanelPort.outlet (inkl. room) = Dose/Raum hinter dem Ziel-Port,
//   patchPanelPort.switchPort (inkl. switch) = derzeit dort angeschlossener Switch-Port
export interface PatchPlanItem {
  updatedAt?: string;
  id: number;
  action: PatchPlanAction;
  switchPortId: number;
  switchPort?: Port & { switch?: { id: number; hostname: string } };
  patchPanelPortId?: number | null;
  patchPanelPort?: (PatchPanelPort & { patchPanel?: { id: number; name: string } }) | null;
  note?: string | null;
  // „Erledigt"-Häkchen der Arbeitsliste (serverseitig, nur bei genehmigten Plänen setzbar).
  doneAt?: string | null;
  doneBy?: { id: number; name: string } | null;
}

// Konflikt einer Position (POST /patchplans/:id/check bzw. 409-Antwort von …/implement).
export interface PatchPlanConflict {
  itemId: number;
  message: string;
}
export interface PatchPlanCheckResult {
  ok: boolean;
  conflicts: PatchPlanConflict[];
}

export interface PatchPlan {
  id: number;
  title: string;
  description?: string | null;
  status: PatchPlanStatus;
  createdBy?: { id: number; name: string } | null;
  approvedAt?: string | null;
  implementedAt?: string | null;
  completionNote?: string | null;
  items?: PatchPlanItem[];
  createdAt: string;
  updatedAt: string;
  _count?: { items: number };
}

// Benannte, serverseitig gespeicherte Ansicht (Filterzustand) einer Listenseite.
// `state` ist bewusst formfrei: Welche Filter eine Seite kennt, entscheidet die
// Oberfläche (siehe components/SavedViews.tsx); das Backend speichert nur.
export interface SavedView {
  id: number;
  /** Listenseite, z. B. 'devices'. */
  scope: string;
  name: string;
  state: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}
