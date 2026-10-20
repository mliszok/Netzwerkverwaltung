// Zentrale Beschriftungen für Enum-Werte des Backends. Bisher lagen Gerätetyp-,
// Rollen- und Statuslabels mehrfach (und leicht abweichend) in einzelnen Seiten.
// Neue Seiten importieren ausschließlich von hier; Farbwerte liegen in theme.ts.

import type {
  DeviceStatus,
  DeviceType,
  NodeKind,
  PatchPanelMedium,
  PatchPlanAction,
  PatchPlanStatus,
  PortMode,
  PortStatus,
  Role,
} from '../types';
import { deviceStatusLabel, portStatusLabel } from '../theme';

/** Gerätetypen (Endgeräte) mit Anzeigename – Reihenfolge = Reihenfolge in Auswahlfeldern. */
export const DEVICE_TYPES: { value: DeviceType; label: string }[] = [
  { value: 'PC', label: 'PC' },
  { value: 'NOTEBOOK', label: 'Notebook' },
  { value: 'PRINTER', label: 'Drucker' },
  { value: 'PHONE', label: 'Telefon' },
  { value: 'ACCESS_POINT', label: 'Access Point' },
  { value: 'CAMERA', label: 'Kamera' },
  { value: 'SERVER', label: 'Server' },
  { value: 'NAS', label: 'NAS' },
  { value: 'IOT', label: 'IoT-Gerät' },
  { value: 'OTHER', label: 'Sonstiges' },
];
export const deviceTypeLabel: Record<DeviceType, string> = Object.fromEntries(
  DEVICE_TYPES.map((t) => [t.value, t.label]),
) as Record<DeviceType, string>;

/** Beschriftung eines Gerätetyps; unbekannte Werte werden unverändert angezeigt. */
export const labelDeviceType = (value: string | { type?: string; equipmentProfile?: { type?: { name?: string } } | null } | null | undefined): string => {
  if (value && typeof value === 'object') return value.equipmentProfile?.type?.name || labelDeviceType(value.type);
  return (value && (deviceTypeLabel as Record<string, string>)[value]) || (value ?? '');
};

/** Benutzerrollen („Administrator / Techniker / Leser"). */
export const ROLES: { value: Role; label: string }[] = [
  { value: 'ADMIN', label: 'Administrator' },
  { value: 'TECHNICIAN', label: 'Techniker' },
  { value: 'READER', label: 'Leser' },
  { value: 'SITE_ADMIN', label: 'Standortverwaltung' },
  { value: 'AUDITOR', label: 'Auditor' },
  { value: 'EXPORTER', label: 'Nur Export' },
];
export const roleLabel: Record<Role, string> = Object.fromEntries(ROLES.map((r) => [r.value, r.label])) as Record<
  Role,
  string
>;
export const labelRole = (r: string | null | undefined): string =>
  (r && (roleLabel as Record<string, string>)[r]) || (r ?? '');

/** Geräte-Lebenszyklus (Reihenfolge für Auswahlfelder) – Labels stammen aus theme.ts. */
export const DEVICE_STATUSES: DeviceStatus[] = ['PLANNED', 'ACTIVE', 'SPARE', 'MAINTENANCE', 'DEFECTIVE', 'REPLACED', 'RETIRED'];
export { deviceStatusLabel, portStatusLabel };
export const labelDeviceStatus = (s: string | null | undefined): string => (s && deviceStatusLabel[s]) || (s ?? '');
export const labelPortStatus = (s: PortStatus | string | null | undefined): string =>
  (s && portStatusLabel[s]) || (s ?? '');

export const portModeLabel: Record<PortMode, string> = { ACCESS: 'Access', TRUNK: 'Trunk' };

export const nodeKindLabel: Record<NodeKind, string> = { SWITCH: 'Switch', SD_RED: 'SD-RED', CUSTOM: 'Netzwerkgerät' };

export const patchPanelMediumLabel: Record<PatchPanelMedium, string> = { COPPER: 'Kupfer', FIBER: 'Glasfaser' };

/** Aktionen des Audit-Logs. */
export const auditActionLabel: Record<string, string> = {
  CREATE: 'Angelegt',
  UPDATE: 'Geändert',
  DELETE: 'Gelöscht',
  EXPORT: 'Exportiert',
};
export const auditActionColor: Record<string, 'success' | 'info' | 'error' | 'default'> = {
  CREATE: 'success',
  UPDATE: 'info',
  DELETE: 'error',
  EXPORT: 'default',
};
/** Alle Aktionen des Audit-Logs (Reihenfolge für Filter). */
export const AUDIT_ACTIONS = ['CREATE', 'UPDATE', 'DELETE', 'EXPORT'] as const;

/** Objekttypen des Audit-Logs (Controller-Namen) in lesbarer Form. */
export const auditObjectTypeLabel: Record<string, string> = {
  SystemUpdate: 'Systemupdate',
  Equipment: 'Infrastruktur / Inventar',
  EquipmentTypes: 'Gerätetyp / Vorlage',
  Sites: 'Standort',
  Buildings: 'Gebäude',
  Floors: 'Etage',
  Rooms: 'Raum',
  Racks: 'Rack',
  RackDevices: 'Rack-Gerät',
  RackDeviceCategories: 'Rack-Gerätekategorie',
  Switches: 'Netzwerkgerät',
  Ports: 'Port',
  PatchPanels: 'Patchfeld',
  PatchPanelPorts: 'Patchfeld-Port',
  PatchPanelPortsLegacy: 'Patchfeld-Port (historischer Eintrag)',
  ChangeRequests: 'Änderungsfreigabe',
  ChangeApprovalSettings: 'Freigabeeinstellung',
  Outlets: 'Datendose',
  Devices: 'Gerät',
  Vlans: 'VLAN',
  Subnets: 'Subnetz',
  IpReservations: 'IP-Reservierung',
  PatchPlans: 'Patchplan',
  Users: 'Benutzer',
  Tenants: 'Mandant',
  Topology: 'Topologie',
  Backup: 'Sicherung',
  Audit: 'Audit-Aufbewahrung',
  Import: 'CSV-Import',
  SnmpDefault: 'SNMP-Standard',
  SavedViews: 'Gespeicherte Ansicht',
};
export const labelAuditObjectType = (t: string): string => auditObjectTypeLabel[t] ?? t;

/** Hinweistypen der Konsistenzprüfung (Enum-Namen des Backends). */
export const consistencyTypeLabel: Record<string, string> = {
  PORT_OHNE_GEGENSTELLE: 'Port ohne Gegenstelle',
  PORT_OHNE_VLAN: 'Port ohne VLAN',
  PORT_GERAET_OHNE_LINK: 'Port mit Gerät ohne Link',
  DOSE_DEFEKT: 'Datendose defekt',
  DOSE_OHNE_PATCHFELD: 'Datendose ohne Patchfeld',
  GERAET_OHNE_DOSE: 'Gerät ohne Datendose',
  MAC_DOPPELT: 'MAC-Adresse doppelt',
  IP_DOPPELT: 'IP-Adresse doppelt',
  TOPOLOGIE_ABWEICHUNG: 'Topologie weicht ab',
};
export const labelConsistencyType = (t: string): string => consistencyTypeLabel[t] ?? t;

/** Status eines Patchplans (Label + MUI-Chip-Farbe). */
export const PATCH_PLAN_STATUS: Record<PatchPlanStatus, { label: string; color: 'default' | 'info' | 'success' }> = {
  DRAFT: { label: 'Entwurf', color: 'default' },
  APPROVED: { label: 'Genehmigt', color: 'info' },
  IMPLEMENTED: { label: 'Umgesetzt', color: 'success' },
};
export const patchPlanStatusLabel = (s: PatchPlanStatus | string): string =>
  (PATCH_PLAN_STATUS as Record<string, { label: string }>)[s]?.label ?? s;

/** Aktion einer Patchplan-Position. */
export const patchPlanActionLabel: Record<PatchPlanAction, string> = { CONNECT: 'Verbinden', DISCONNECT: 'Trennen' };
