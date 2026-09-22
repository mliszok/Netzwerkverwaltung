// Query-Key-Factory und typisierte Listen-Hooks für react-query.
//
// Konventionen:
// - Listen:   ['<plural>']              z. B. ['switches']
// - Details:  ['<singular>', <id>]      z. B. ['switch', 12]  – die ID ist IMMER eine Number
//   (useParams liefert Strings; `toId()` normalisiert, damit Invalidierungen aus
//   Dialogen und Detailseiten denselben Cache-Eintrag treffen).
// - `details` = Präfix aller Detail-Keys eines Typs, für „alle Detailansichten invalidieren".
// - Die Strings entsprechen den bisher inline verwendeten Keys, damit ältere Seiten
//   (noch mit Inline-Keys) weiterhin dieselben Caches teilen.
//
// Beispiel:
//   const { data } = useSites();
//   qc.invalidateQueries({ queryKey: queryKeys.racks.detail(rackId) });
//   qc.invalidateQueries({ queryKey: queryKeys.switches.details }); // alle Switch-Details

import { useQuery, type UseQueryOptions } from '@tanstack/react-query';
import { api } from './client';
import type {
  AuditEntry,
  ConsistencyReport,
  DashboardStats,
  Device,
  Floor,
  IpReservation,
  Outlet,
  PatchPanel,
  PatchPlan,
  Rack,
  RackDeviceCategory,
  Room,
  Site,
  Subnet,
  SwitchModel,
  Tenant,
  User,
  Vlan,
} from '../types';

/** ID-Normalisierung: '12' | 12 → 12. Ungültige Werte (undefined, 'abc') → NaN (kein Treffer). */
export const toId = (id: number | string | null | undefined): number =>
  id == null || id === '' ? Number.NaN : Number(id);

type Id = number | string | null | undefined;

function entity<L extends string, D extends string>(list: L, detail: D) {
  return {
    all: [list] as const,
    details: [detail] as const,
    detail: (id: Id) => [detail, toId(id)] as const,
  };
}

export const queryKeys = {
  sites: { ...entity('sites', 'site') },
  buildings: { ...entity('buildings', 'building') },
  floors: { ...entity('floors', 'floor') },
  rooms: { ...entity('rooms', 'room') },
  racks: { ...entity('racks', 'rack') },
  rackDeviceCategories: { all: ['rackDeviceCategories'] as const },
  switches: {
    ...entity('switches', 'switch'),
    snmp: (id: Id) => ['switch-snmp', toId(id)] as const,
  },
  ports: { bySwitch: (switchId: Id) => ['ports', toId(switchId)] as const },
  patchpanels: { ...entity('patchpanels', 'patchpanel') },
  outlets: { ...entity('outlets', 'outlet') },
  devices: { ...entity('devices', 'device') },
  vlans: { ...entity('vlans', 'vlan') },
  subnets: { ...entity('subnets', 'subnet') },
  ipam: {
    /** IP-Lookup im Geräteformular (GET /ipam/lookup): Subnetz + Konflikte zu einer Adresse. */
    lookup: (ip: string, excludeDeviceId?: Id | null) =>
      ['ipam-lookup', ip, excludeDeviceId == null ? null : toId(excludeDeviceId)] as const,
  },
  ipReservations: { all: ['ip-reservations'] as const },
  patchplans: { ...entity('patchplans', 'patchplan') },
  users: { all: ['users'] as const, me: ['users', 'me'] as const },
  tenants: { all: ['tenants'] as const },
  audit: {
    all: ['audit'] as const,
    /** Objekt-Verlauf (GET /audit/object). objectType = Controller-Name, z. B. 'Racks'. */
    object: (objectType: string, objectId: Id) => ['history', objectType, toId(objectId)] as const,
    retention: ['audit-retention'] as const,
  },
  dashboard: {
    stats: ['dashboard'] as const,
    consistency: ['consistency'] as const,
  },
  topology: {
    scans: ['topology-scans'] as const,
    scan: (id: Id) => ['topology-scan', toId(id)] as const,
    links: ['topology-links'] as const,
    drift: ['topology-drift'] as const,
  },
  snmpDefault: ['snmp-default'] as const,
  /** Gespeicherte Ansichten (benannte Filter) je Listenseite – immer pro scope. */
  savedViews: { scope: (scope: string) => ['saved-views', scope] as const },
  search: (q: string) => ['search', q] as const,
  system: {
    health: ['health'] as const,
    metrics: ['metrics'] as const,
    firstLogin: ['first-login'] as const,
  },
} as const;

/** Nur `enabled`/`staleTime` etc. – Key und Fetcher setzen die Hooks selbst. */
type ListOptions<T> = Omit<UseQueryOptions<T, unknown, T, readonly unknown[]>, 'queryKey' | 'queryFn'>;

function listHook<T>(key: readonly unknown[], path: string) {
  return (options?: ListOptions<T>) =>
    useQuery<T, unknown, T, readonly unknown[]>({
      queryKey: key,
      queryFn: async () => (await api.get<T>(path)).data,
      ...options,
    });
}

// Typisierte Listen-Hooks (Volllisten, 30 s stale – s. QueryClient in main.tsx).
export const useSites = listHook<Site[]>(queryKeys.sites.all, '/sites');
export const useFloors = listHook<Floor[]>(queryKeys.floors.all, '/floors');
export const useRooms = listHook<Room[]>(queryKeys.rooms.all, '/rooms');
export const useRacks = listHook<Rack[]>(queryKeys.racks.all, '/racks');
export const useSwitches = listHook<SwitchModel[]>(queryKeys.switches.all, '/switches');
export const usePatchPanels = listHook<PatchPanel[]>(queryKeys.patchpanels.all, '/patchpanels');
export const useOutlets = listHook<Outlet[]>(queryKeys.outlets.all, '/outlets');
export const useDevices = listHook<Device[]>(queryKeys.devices.all, '/devices');
export const useVlans = listHook<Vlan[]>(queryKeys.vlans.all, '/vlans');
export const useSubnets = listHook<Subnet[]>(queryKeys.subnets.all, '/subnets');
export const useIpReservations = listHook<IpReservation[]>(queryKeys.ipReservations.all, '/ip-reservations');
export const usePatchPlans = listHook<PatchPlan[]>(queryKeys.patchplans.all, '/patchplans');
export const useRackDeviceCategories = listHook<RackDeviceCategory[]>(
  queryKeys.rackDeviceCategories.all,
  '/rack-device-categories',
);
export const useUsers = listHook<User[]>(queryKeys.users.all, '/users');
export const useTenants = listHook<Tenant[]>(queryKeys.tenants.all, '/tenants');
export const useDashboardStats = listHook<DashboardStats>(queryKeys.dashboard.stats, '/dashboard');
export const useConsistency = listHook<ConsistencyReport>(queryKeys.dashboard.consistency, '/dashboard/consistency');

/** Audit-Log (neueste zuerst), begrenzt auf `take` Einträge. */
export const useAuditLog = (take = 500, options?: ListOptions<AuditEntry[]>) =>
  useQuery<AuditEntry[], unknown, AuditEntry[], readonly unknown[]>({
    queryKey: [...queryKeys.audit.all, take],
    queryFn: async () => (await api.get<AuditEntry[]>('/audit', { params: { take } })).data,
    ...options,
  });

/** Generischer Detail-Hook: useDetail<Rack>(queryKeys.racks.detail(id), `/racks/${id}`). */
export function useDetail<T>(key: readonly unknown[], path: string, options?: ListOptions<T>) {
  const id = key[key.length - 1];
  const { enabled, ...rest } = options ?? {};
  const validId = !(typeof id === 'number' && Number.isNaN(id));
  return useQuery<T, unknown, T, readonly unknown[]>({
    queryKey: key,
    queryFn: async () => (await api.get<T>(path)).data,
    ...rest,
    // Ungültige IDs (NaN) gar nicht erst anfragen – QueryState zeigt dann „Nicht gefunden".
    enabled: validId && (enabled ?? true),
  });
}

/** True, wenn ein Detail-Key eine ungültige (nicht numerische) ID trägt. */
export const isInvalidId = (id: Id): boolean => Number.isNaN(toId(id));
