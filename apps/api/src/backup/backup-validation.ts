import {
  DeviceStatus,
  DeviceType,
  NodeKind,
  PatchPanelMedium,
  PatchPlanAction,
  PatchPlanStatus,
  PortMedium,
  PortMode,
  PortStatus,
} from '@prisma/client';
import { RESOURCE_KINDS, validateAttachment, validateCable } from '../resources/resource-validation';
import { validatePlanFiles, validPlanArea } from '../floor-plans/floor-plan-validation';
import { definitionErrors, isRecord, referenceValues, valueErrors } from '../equipment/validation';
import { CONNECTORS, ENDPOINT_CATEGORIES, type EquipmentField } from '../equipment/catalog';
import { connectionError, endpointErrors } from '../equipment/endpoints';

// Strukturelle Pruefung eines JSON-Mandanten-Backups VOR der Import-Transaktion.
// Frueher lief das Dokument als `any` direkt in Prisma – Tippfehler, fehlende
// Verweise oder falsche Enum-Werte endeten als 500 mitten in der Transaktion.
// Jetzt: 400 mit Pfadangabe (z.B. `outlets[3].roomId`) und ohne DB-Zugriff.

/** Schema-Version des JSON-Backups. */
export const SUPPORTED_BACKUP_VERSION = 4;

export interface BackupIssue {
  path: string;
  message: string;
}

/** Listen eines Backups in Import-Reihenfolge (Fremdschluessel-Abhaengigkeiten). */
export const BACKUP_LISTS = [
  'sites',
  'buildings',
  'floors',
  'rooms',
  'racks',
  'rackPhotos', 'rackPhotoChecks', 'rackPhotoChanges',
  'rackDeviceCategories',
  'rackDevices',
  'vlans',
  'subnets',
  'switches',
  'patchPanels',
  'outlets',
  'patchPanelPorts',
  'ports',
  'portTaggedVlans',
  'devices',
  'patchPlans',
  'patchPlanItems',
  'ipReservations',
  'documentationRecords',
  'documentationEvents',
  'walkthroughDrafts',
  'savedViews',
  'objectResources',
  'issueWorkflows',
  'floorPlans',
  'floorPlanAreas',
  'equipmentTypes', 'equipmentProfiles', 'equipmentEndpoints', 'equipmentConnections',
] as const;
export type BackupListKey = (typeof BACKUP_LISTS)[number];

const MAX_ISSUES = 50;

type Rec = Record<string, unknown>;

interface ListSpec {
  key: BackupListKey;
  label: string;
  /** Datensaetze werden per `id` von anderen Listen referenziert (Pflicht-Ganzzahl). */
  referenced?: boolean;
  /** Pflicht-Strings (nicht leer). */
  strings?: string[];
  /** Pflicht-Ganzzahlen. */
  ints?: string[];
  optionalStrings?: string[];
  optionalInts?: string[];
  /** Optionale Datumsfelder (ISO-String oder null). */
  dates?: string[];
  /** Optionale Enum-Felder mit erlaubten Werten. */
  enums?: Record<string, readonly string[]>;
  /** Fremdschluessel: Feld -> referenzierte Liste; required = darf nicht null sein. */
  refs?: Record<string, { list: BackupListKey; required?: boolean }>;
  /** Feldkombinationen, die innerhalb der Liste eindeutig sein muessen (NULL zaehlt nicht). */
  unique?: string[][];
}

const SPECS: ListSpec[] = [
  { key: 'rackPhotos', label: 'Rack-Fotoversion', referenced: true, refs: { rackId: { list: 'racks', required: true } }, optionalInts: ['checkedRevision', 'baselineRevision'], dates: ['uploadedAt', 'capturedAt', 'checkedAt'], optionalStrings: ['uploadedByName', 'checkedByName', 'comment'] },
  { key: 'rackPhotoChecks', label: 'Rack-Fotoprüfung', refs: { photoId: { list: 'rackPhotos', required: true } }, ints: ['revision'], dates: ['checkedAt'], optionalStrings: ['checkedByName', 'note'] },
  { key: 'rackPhotoChanges', label: 'Rack-Fotoänderung', refs: { rackId: { list: 'racks', required: true } }, ints: ['revision', 'objectId'], strings: ['objectType', 'objectName', 'action'], dates: ['createdAt'], enums: { action: ['INSERT', 'UPDATE', 'DELETE'], objectType: ['Rack', 'Switch', 'RackDevice', 'PatchPanel', 'Port', 'PatchPanelPort', 'Device', 'EquipmentConnection'] }, unique: [['rackId', 'revision']] },
  { key: 'equipmentTypes', label: 'Gerätetyp', referenced: true, strings: ['key', 'name', 'icon', 'color', 'target'], unique: [['key']] },
  { key: 'equipmentProfiles', label: 'Geräteprofil', referenced: true, optionalInts: ['rackPosition', 'rackUnits'], refs: { typeId: { list: 'equipmentTypes', required: true }, switchId: { list: 'switches' }, rackDeviceId: { list: 'rackDevices' }, deviceId: { list: 'devices' }, roomId: { list: 'rooms' }, rackId: { list: 'racks' } }, unique: [['switchId'], ['rackDeviceId'], ['deviceId']] },
  { key: 'equipmentEndpoints', label: 'Geräteanschluss', referenced: true, strings: ['name', 'category', 'connector', 'direction'], optionalStrings: ['role', 'sourceField'], optionalInts: ['sourceIndex'], refs: { profileId: { list: 'equipmentProfiles', required: true }, portId: { list: 'ports' } }, unique: [['profileId', 'name'], ['portId'], ['profileId', 'sourceField', 'sourceIndex']] },
  { key: 'equipmentConnections', label: 'Geräteverbindung', refs: { aId: { list: 'equipmentEndpoints', required: true }, bId: { list: 'equipmentEndpoints', required: true } }, optionalStrings: ['cableId', 'note'] },
  { key: 'floorPlans', label: 'Etagenplan', referenced: true, strings: ['name', 'fileName', 'contentType', 'content', 'preview'], ints: ['page', 'width', 'height'], dates: ['createdAt'], refs: { floorId: { list: 'floors', required: true } } },
  { key: 'floorPlanAreas', label: 'Raumfläche', refs: { planId: { list: 'floorPlans', required: true }, roomId: { list: 'rooms', required: true } }, unique: [['planId', 'roomId', 'x', 'y', 'width', 'height']] },
  { key: 'objectResources', label: 'Zusatzdaten', strings: ['kind', 'category', 'name'], ints: ['objectId'], optionalStrings: ['content', 'contentType'], enums: { kind: RESOURCE_KINDS, category: ['ATTACHMENT', 'CABLE', 'INTEGRATION', 'COMMENT', 'TASK'] } },
  { key: 'issueWorkflows', label: 'Hinweiszuständigkeit', strings: ['key'], optionalStrings: ['assigneeEmail', 'reason'], dates: ['deferredUntil'], unique: [['key']] },
  { key: 'documentationRecords', label: 'Prüfstand', ints: ['objectId'], strings: ['kind'], enums: { kind: ['room', 'rack', 'switch'] }, optionalStrings: ['note', 'checkedFingerprint', 'exportedFingerprint'], dates: ['checkedAt', 'exportedAt'], unique: [['kind', 'objectId']] },
  { key: 'documentationEvents', label: 'Prüfereignis', ints: ['objectId'], strings: ['kind', 'objectName', 'fingerprint'], enums: { kind: ['room', 'rack', 'switch'] }, optionalStrings: ['note', 'checkedByName'], dates: ['checkedAt'] },
  { key: 'walkthroughDrafts', label: 'Begehungsstand', strings: ['fingerprint'], refs: { roomId: { list: 'rooms', required: true } }, unique: [['roomId']] },
  { key: 'savedViews', label: 'Gespeicherte Ansicht', strings: ['name', 'scope'] },
  {
    key: 'sites',
    label: 'Standort',
    referenced: true,
    strings: ['name'],
    optionalStrings: ['address'],
    optionalInts: ['sortOrder'],
  },
  {
    key: 'buildings',
    label: 'Gebäude',
    referenced: true,
    strings: ['name'],
    refs: { siteId: { list: 'sites', required: true } },
  },
  {
    key: 'floors',
    label: 'Etage',
    referenced: true,
    strings: ['name'],
    optionalInts: ['level'],
    refs: { buildingId: { list: 'buildings', required: true } },
    unique: [['buildingId', 'name']],
  },
  {
    key: 'rooms',
    label: 'Raum',
    referenced: true,
    strings: ['name'],
    optionalStrings: ['description'],
    refs: { floorId: { list: 'floors', required: true } },
    unique: [['floorId', 'name']],
  },
  {
    key: 'racks',
    label: 'Rack',
    referenced: true,
    strings: ['name'],
    optionalInts: ['heightUnits', 'photoRevision'],
    optionalStrings: ['description'],
    refs: { roomId: { list: 'rooms' }, activePhotoId: { list: 'rackPhotos' } },
  },
  {
    key: 'rackDeviceCategories',
    label: 'Rack-Gerätekategorie',
    referenced: true,
    strings: ['name'],
    optionalStrings: ['color'],
  },
  {
    key: 'rackDevices',
    label: 'Rack-Gerät',
    referenced: true,
    strings: ['name'],
    optionalInts: ['rackPosition', 'rackUnits'],
    optionalStrings: ['managementIp', 'serialNumber', 'description'],
    refs: { categoryId: { list: 'rackDeviceCategories', required: true }, rackId: { list: 'racks' } },
  },
  {
    key: 'vlans',
    label: 'VLAN',
    referenced: true,
    strings: ['name'],
    ints: ['vlanId'],
    optionalStrings: ['color', 'description'],
    unique: [['vlanId']],
  },
  {
    key: 'subnets',
    label: 'Subnetz',
    strings: ['name', 'cidr'],
    optionalStrings: ['gateway', 'description'],
    refs: { vlanId: { list: 'vlans' } },
    unique: [['cidr']],
  },
  {
    key: 'switches',
    label: 'Netzwerkknoten',
    referenced: true,
    strings: ['hostname'],
    optionalInts: ['rackPosition', 'rackUnits', 'portCount'],
    optionalStrings: ['vendor', 'model', 'managementIp', 'serialNumber', 'firmware', 'description'],
    enums: { kind: Object.values(NodeKind) },
    refs: { rackId: { list: 'racks' } },
    unique: [['hostname']],
  },
  {
    key: 'patchPanels',
    label: 'Patchfeld',
    referenced: true,
    strings: ['name'],
    optionalInts: ['rackPosition', 'rackUnits', 'portCount'],
    optionalStrings: ['description'],
    enums: { medium: Object.values(PatchPanelMedium) },
    refs: { rackId: { list: 'racks' } },
  },
  {
    key: 'outlets',
    label: 'Datendose',
    referenced: true,
    strings: ['label'],
    optionalStrings: ['description'],
    refs: { roomId: { list: 'rooms' } },
    unique: [['roomId', 'label']],
  },
  {
    key: 'patchPanelPorts',
    label: 'Patchfeld-Port',
    referenced: true,
    ints: ['number'],
    optionalStrings: ['note', 'color'],
    refs: {
      patchPanelId: { list: 'patchPanels', required: true },
      outletId: { list: 'outlets' },
      linkedPanelPortId: { list: 'patchPanelPorts' },
    },
    unique: [['patchPanelId', 'number'], ['outletId'], ['linkedPanelPortId']],
  },
  {
    key: 'ports',
    label: 'Switch-Port',
    referenced: true,
    strings: ['name'],
    optionalStrings: ['description', 'speed', 'duplex'],
    enums: { mode: Object.values(PortMode), status: Object.values(PortStatus), medium: Object.values(PortMedium) },
    refs: {
      switchId: { list: 'switches', required: true },
      vlanId: { list: 'vlans' },
      patchPanelPortId: { list: 'patchPanelPorts' },
      linkedPortId: { list: 'ports' },
    },
    unique: [['switchId', 'name'], ['patchPanelPortId'], ['linkedPortId']],
  },
  {
    key: 'portTaggedVlans',
    label: 'Port-Tagged-VLAN',
    refs: { portId: { list: 'ports', required: true }, vlanId: { list: 'vlans', required: true } },
    unique: [['portId', 'vlanId']],
  },
  {
    key: 'devices',
    label: 'Gerät',
    referenced: true,
    strings: ['name'],
    optionalStrings: ['ipAddress', 'macAddress', 'serialNumber'],
    dates: ['commissionedAt', 'decommissionedAt', 'warrantyUntil'],
    enums: { type: Object.values(DeviceType), status: Object.values(DeviceStatus) },
    refs: {
      roomId: { list: 'rooms' },
      outletId: { list: 'outlets' },
      portId: { list: 'ports' },
      replacedById: { list: 'devices' },
    },
    unique: [['portId']],
  },
  {
    key: 'patchPlans',
    label: 'Patchplan',
    referenced: true,
    strings: ['title'],
    optionalStrings: ['description', 'completionNote'],
    dates: ['approvedAt', 'implementedAt'],
    enums: { status: Object.values(PatchPlanStatus) },
  },
  {
    key: 'patchPlanItems',
    label: 'Patchplan-Position',
    optionalStrings: ['note'],
    // doneById wird bewusst nicht geprüft: Benutzer sind nicht Teil des Backups, der Import setzt null.
    dates: ['doneAt'],
    enums: { action: Object.values(PatchPlanAction) },
    refs: {
      planId: { list: 'patchPlans', required: true },
      switchPortId: { list: 'ports', required: true },
      patchPanelPortId: { list: 'patchPanelPorts' },
    },
  },
  {
    key: 'ipReservations',
    label: 'IP-Reservierung',
    strings: ['ipAddress'],
    optionalStrings: ['hostname', 'description', 'macAddress'],
    unique: [['ipAddress']],
  },
];

function isRec(v: unknown): v is Rec {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v);
}
function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== '';
}
function isDateLike(v: unknown): boolean {
  return (typeof v === 'string' && !Number.isNaN(Date.parse(v))) || v instanceof Date;
}

class Collector {
  readonly issues: BackupIssue[] = [];
  add(path: string, message: string) {
    if (this.issues.length < MAX_ISSUES) this.issues.push({ path, message });
  }
  get full(): boolean {
    return this.issues.length >= MAX_ISSUES;
  }
}

/**
 * Prueft ein Backup-Dokument strukturell (Listen, Pflichtfelder, Typen,
 * Enum-Werte, Verweise zwischen den Listen, Eindeutigkeit). Liefert eine
 * (auf MAX_ISSUES begrenzte) Liste von Befunden mit Pfadangabe – leer = gueltig.
 */
export function validateBackupDocument(doc: unknown): BackupIssue[] {
  const c = new Collector();
  if (!isRec(doc)) {
    c.add('$', 'Backup-Datei ist kein JSON-Objekt.');
    return c.issues;
  }
  if (!Array.isArray(doc.sites)) {
    c.add('sites', 'Ungültige Backup-Datei (keine „sites"-Liste gefunden).');
    return c.issues;
  }
  if (doc.version !== undefined && ![1, 2, 3, SUPPORTED_BACKUP_VERSION].includes(Number(doc.version))) {
    c.add(
      'version',
      `Nicht unterstützte Backup-Version ${String(doc.version)} (erwartet ${SUPPORTED_BACKUP_VERSION}).`,
    );
  }
  if (doc.tenant !== undefined) {
    if (!isRec(doc.tenant)) c.add('tenant', 'Muss ein Objekt sein.');
    else if (doc.tenant.name !== undefined && typeof doc.tenant.name !== 'string')
      c.add('tenant.name', 'Muss ein Text sein.');
    if (isRec(doc.tenant)) {
      for (const key of ['patchPlanningEnabled', 'topologyScanEnabled']) if (doc.tenant[key] != null && typeof doc.tenant[key] !== 'boolean') c.add('tenant.' + key, 'Muss ein Wahrheitswert sein.');
      const interval = doc.tenant.topologyScanInterval;
      if (interval != null && (!isInt(interval) || interval < 1 || interval > 168)) c.add('tenant.topologyScanInterval', 'Intervall muss zwischen 1 und 168 Stunden liegen.');
    }
  }

  // 1. Durchgang: Listen-Typen und ID-Mengen (fuer Verweise, auch vorwaerts).
  const lists = new Map<BackupListKey, Rec[]>();
  const ids = new Map<BackupListKey, Set<number>>();
  for (const spec of SPECS) {
    const raw = doc[spec.key];
    if (raw === undefined || raw === null) {
      lists.set(spec.key, []);
      ids.set(spec.key, new Set());
      continue;
    }
    if (!Array.isArray(raw)) {
      c.add(spec.key, 'Muss eine Liste sein.');
      lists.set(spec.key, []);
      ids.set(spec.key, new Set());
      continue;
    }
    const rows: Rec[] = [];
    const idSet = new Set<number>();
    raw.forEach((row, i) => {
      if (!isRec(row)) {
        c.add(`${spec.key}[${i}]`, `${spec.label} muss ein Objekt sein.`);
        return;
      }
      rows.push(row);
      if (spec.referenced) {
        if (!isInt(row.id)) c.add(`${spec.key}[${i}].id`, 'Fehlende oder ungültige ID (ganze Zahl erwartet).');
        else if (idSet.has(row.id)) c.add(`${spec.key}[${i}].id`, `ID ${row.id} kommt mehrfach vor.`);
        else idSet.add(row.id);
      }
    });
    lists.set(spec.key, rows);
    ids.set(spec.key, idSet);
  }

  // 2. Durchgang: Felder, Enums, Verweise, Eindeutigkeit.
  for (const spec of SPECS) {
    if (c.full) break;
    const rows = lists.get(spec.key) ?? [];
    const seen = new Map<string, Set<string>>();
    rows.forEach((row, i) => {
      if (c.full) return;
      const p = (field: string) => `${spec.key}[${i}].${field}`;
      if (spec.key === 'devices' && row.wiredConnectionExpected !== undefined && typeof row.wiredConnectionExpected !== 'boolean') c.add(p('wiredConnectionExpected'), 'Muss ein Wahrheitswert sein.');
      for (const f of spec.strings ?? []) {
        if (!isNonEmptyString(row[f])) c.add(p(f), 'Pflichtfeld fehlt oder ist kein Text.');
      }
      if (spec.key === 'racks' && row.activePhotoId != null) {
        const photo = lists.get('rackPhotos')?.find(p => p.id === row.activePhotoId);
        if (photo?.rackId !== row.id) c.add(p('activePhotoId'), 'Aktuelles Foto gehört nicht zu diesem Rack.');
      }
      if (['rackPhotos', 'rackPhotoChecks', 'rackPhotoChanges'].includes(spec.key)) {
        const photo = spec.key === 'rackPhotoChecks' ? lists.get('rackPhotos')?.find(p => p.id === row.photoId) : row;
        const rack = lists.get('racks')?.find(r => r.id === photo?.rackId);
        const revision = row[spec.key === 'rackPhotos' ? 'checkedRevision' : 'revision'];
        if (revision != null && (!isInt(revision) || Number(revision) < 0 || Number(revision) > Number(rack?.photoRevision ?? 0))) c.add(p('revision'), 'Fotostand liegt außerhalb der Rack-Historie.');
        if (spec.key === 'rackPhotos' && row.baselineRevision != null && (!isInt(row.baselineRevision) || Number(row.baselineRevision) < 0 || Number(row.baselineRevision) > Number(rack?.photoRevision ?? 0))) c.add(p('baselineRevision'), 'Fotostand liegt außerhalb der Rack-Historie.');
        for (const field of ['oldValue', 'newValue']) if (row[field] != null && (!isRec(row[field]) || JSON.stringify(row[field]).length > 16000)) c.add(p(field), 'Ungültige Änderungsdaten.');
      }
      if (['savedViews', 'walkthroughDrafts'].includes(spec.key) && (!isRec(row.state) || Buffer.byteLength(JSON.stringify(row.state)) > (spec.key === 'savedViews' ? 8192 : 262144))) c.add(p('state'), 'Ungültiger oder zu großer Zustand.');
      if (spec.key === 'documentationRecords' && typeof row.kind === 'string') {
        const target = ({ rack: 'racks', switch: 'switches', room: 'rooms' } as const)[row.kind as 'rack'];
        if (target && !ids.get(target)?.has(row.objectId as number)) c.add(p('objectId'), 'Prüfstand verweist auf ein fehlendes Objekt.');
      }
      if (spec.key === 'floorPlans') {
        const issue = validatePlanFiles(row.content, row.contentType, row.preview, row.width, row.height);
        if (issue) c.add(p('content'), issue);
        if (!Number.isInteger(row.page) || Number(row.page) < 1 || Number(row.page) > 10000 || (row.contentType !== 'application/pdf' && row.page !== 1)) c.add(p('page'), 'Ungültige Planseite.');
        if (String(row.name).length > 255 || String(row.fileName).length > 255) c.add(p('name'), 'Planname oder Dateiname zu lang.');
      }
      if (spec.key === 'equipmentTypes') {
        for (const error of definitionErrors(row)) c.add(p('fields'), error);
      }
      if (spec.key === 'equipmentProfiles') {
        if (row.rackId != null) {
          const rack = lists.get('racks')?.find(rack => rack.id === row.rackId);
          const device = lists.get('devices')?.find(device => device.id === row.deviceId);
          const mode = isRecord(row.values) ? row.values.mountMode : undefined;
          if (!device || device.roomId !== rack?.roomId || row.roomId !== rack?.roomId) c.add(p('rackId'), 'Rackeinbau und Endgeräteraum passen nicht zusammen.');
          if (!['HE-belegend', 'Seitlich / 0U'].includes(String(mode))) c.add(p('rackId'), 'Einbauart passt nicht zur Rackzuordnung.');
          const units = Number(row.rackUnits ?? 1), position = row.rackPosition;
          if (!Number.isInteger(units) || units < 0 || units > 100 || (mode === 'HE-belegend' ? units < 1 : units !== 0 || position != null)) c.add(p('rackUnits'), 'Ungültige Rackbelegung.');
          if (position != null && (!Number.isInteger(position) || Number(position) < 1 || Number(position) + units - 1 > Number(rack?.heightUnits ?? 42))) c.add(p('rackPosition'), 'Rackposition liegt außerhalb des Racks.');
          if (position != null && units > 0) {
            const peers = [...(lists.get('switches') ?? []), ...(lists.get('patchPanels') ?? []), ...(lists.get('rackDevices') ?? []), ...(lists.get('equipmentProfiles') ?? []).filter(profile => profile.id !== row.id && profile.deviceId != null)];
            if (peers.some(peer => peer.rackId === row.rackId && peer.rackPosition != null && Number(peer.rackUnits ?? 1) > 0 && Number(position) < Number(peer.rackPosition) + Number(peer.rackUnits ?? 1) && Number(peer.rackPosition) < Number(position) + units)) c.add(p('rackPosition'), 'Rackeinbau überschneidet sich mit einem anderen Objekt.');
          }
        } else if (row.rackPosition != null) c.add(p('rackPosition'), 'Rackposition benötigt ein Rack.');
        const targetFields = ['switchId', 'rackDeviceId', 'deviceId'].filter(key => row[key] != null);
        if (targetFields.length !== 1) c.add(p('switchId'), 'Genau ein Inventarobjekt zuordnen.');
        const type = lists.get('equipmentTypes')?.find(type => type.id === row.typeId);
        if (type && definitionErrors(type).length === 0 && Array.isArray(type.fields) && isRecord(row.values)) {
          if (targetFields.length === 1 && ({ switchId: 'switch', rackDeviceId: 'rackdevice', deviceId: 'device' } as Record<string,string>)[targetFields[0]] !== type.target) c.add(p('typeId'), 'Gerätetyp passt nicht zum Inventarbereich.');
          for (const error of valueErrors(type.fields as EquipmentField[], row.values, row.values, false)) c.add(p('values'), error);
          for (const ref of referenceValues(type.fields as EquipmentField[], row.values)) {
            const target = ({ switch: 'switches', rackdevice: 'rackDevices', device: 'devices', room: 'rooms', rack: 'racks' } as Record<string,BackupListKey>)[String(ref.kind)];
            if (!target || !ids.get(target)?.has(Number(ref.id))) c.add(p('values'), 'Objektzuordnung verweist auf einen fehlenden Eintrag.');
          }
        } else c.add(p('values'), 'Ungültige Gerätedaten.');
      }
      if (spec.key === 'equipmentEndpoints') {
        if ((row.sourceField == null) !== (row.sourceIndex == null) || (row.sourceField != null && (!isInt(row.sourceIndex) || Number(row.sourceIndex) < 1))) c.add(p('sourceIndex'), 'Anschlussgruppe benötigt eine Feldkennung und einen positiven Index.');
        for (const error of endpointErrors({ ...row, role: row.role ?? '' })) c.add(p('attributes'), error);
        if (!ENDPOINT_CATEGORIES.includes(row.category as typeof ENDPOINT_CATEGORIES[number]) || !CONNECTORS[String(row.category)]?.includes(String(row.connector)) || !['INPUT','OUTPUT','BIDIRECTIONAL'].includes(String(row.direction)) || !isRecord(row.attributes) || JSON.stringify(row.attributes).length > 8000) c.add(p('category'), 'Ungültiger Geräteanschluss.');
        if (row.portId != null) {
          const port = lists.get('ports')?.find(port => port.id === row.portId);
          const profile = lists.get('equipmentProfiles')?.find(profile => profile.id === row.profileId);
          if (row.category !== 'NETWORK' || port?.switchId !== profile?.switchId) c.add(p('portId'), 'Netzwerkport gehört nicht zum Geräteprofil.');
        }
      }
      if (spec.key === 'equipmentConnections') {
        const endpoints = lists.get('equipmentEndpoints') ?? [];
        const a = endpoints.find(e => e.id === row.aId), b = endpoints.find(e => e.id === row.bId);
        if (a && b && connectionError(a, b)) c.add(p('aId'), connectionError(a, b)!);
        if (row.aId === row.bId || (a && b && (a.profileId === b.profileId || a.category !== b.category || (a.direction === b.direction && a.direction !== 'BIDIRECTIONAL')))) c.add(p('aId'), 'Ungültige Geräteverbindung.');
        const used = lists.get('equipmentConnections')?.filter(link => link.aId === row.aId || link.bId === row.aId || link.aId === row.bId || link.bId === row.bId);
        if ((used?.length ?? 0) > 1) c.add(p('aId'), 'Anschluss ist mehrfach verbunden.');
      }
      if (spec.key === 'floorPlanAreas') {
        if (!validPlanArea(row)) c.add(p('x'), 'Ungültige Raumfläche.');
        const plan = lists.get('floorPlans')?.find(plan => plan.id === row.planId);
        const room = lists.get('rooms')?.find(room => room.id === row.roomId);
        if (plan && room && plan.floorId !== room.floorId) c.add(p('roomId'), 'Raum gehört nicht zur Etage des Plans.');
      }
      if (spec.key === 'objectResources') {
        if (!isRec(row.data) || Buffer.byteLength(JSON.stringify(row.data)) > 32768) c.add(p('data'), 'Ungültige oder zu große Zusatzdaten.');
        else if (row.category === 'ATTACHMENT') { const error = validateAttachment(row.content, row.contentType); if (error) c.add(p('content'), error); }
        else if (row.category === 'CABLE') { const error = validateCable(row.data); if (error) c.add(p('data'), error); }
        else if (['COMMENT', 'TASK'].includes(String(row.category)) && (typeof row.data.text !== 'string' || !row.data.text.trim() || row.data.text.length > 8000 || (row.category === 'TASK' && !['OPEN', 'IN_PROGRESS', 'DONE'].includes(String(row.data.status))))) c.add(p('data'), 'Ungültiger Kommentar / ungültige Aufgabe.');
        else if (row.category === 'INTEGRATION' && (row.kind !== 'tenant' || !['MONITORING', 'DHCP', 'DNS'].includes(String(row.data.source)) || !Array.isArray(row.data.ownedFields) || row.data.ownedFields.some(field => !['name', 'ipAddress'].includes(String(field))))) c.add(p('data'), 'Ungültige Quelle / Datenhoheit.');
        const target = ({ device: 'devices', outlet: 'outlets', patchpanel: 'patchPanels', port: 'ports', panelport: 'patchPanelPorts', room: 'rooms', rack: 'racks', switch: 'switches', rackdevice: 'rackDevices', patchplan: 'patchPlans' } as Record<string, BackupListKey>)[String(row.kind)];
        if (target && !ids.get(target)?.has(row.objectId as number)) c.add(p('objectId'), 'Zusatzdaten verweisen auf ein fehlendes Objekt.');
      }
      if (spec.key === 'issueWorkflows' && typeof row.key === 'string' && !/^[A-Z_]+:[A-Za-z]+:\d+$/.test(row.key)) c.add(p('key'), 'Hinweisschlüssel ungültig.');
      for (const f of spec.ints ?? []) {
        if (!isInt(row[f])) c.add(p(f), 'Pflichtfeld fehlt oder ist keine ganze Zahl.');
      }
      for (const f of spec.optionalStrings ?? []) {
        if (row[f] != null && typeof row[f] !== 'string') c.add(p(f), 'Muss ein Text oder null sein.');
      }
      for (const f of spec.optionalInts ?? []) {
        if (row[f] != null && !isInt(row[f])) c.add(p(f), 'Muss eine ganze Zahl oder null sein.');
      }
      for (const f of spec.dates ?? []) {
        if (row[f] != null && !isDateLike(row[f])) c.add(p(f), 'Muss ein Datum (ISO-8601) oder null sein.');
      }
      for (const [f, allowed] of Object.entries(spec.enums ?? {})) {
        if (row[f] != null && !allowed.includes(row[f] as string)) {
          c.add(p(f), `Ungültiger Wert „${String(row[f])}" (erlaubt: ${allowed.join(', ')}).`);
        }
      }
      if (spec.key === 'ports' && row.macAddresses != null) {
        const macs = row.macAddresses;
        if (!Array.isArray(macs) || macs.some((m) => typeof m !== 'string')) {
          c.add(p('macAddresses'), 'Muss eine Liste von Texten sein.');
        }
      }
      for (const [f, ref] of Object.entries(spec.refs ?? {})) {
        const v = row[f];
        if (v == null) {
          if (ref.required) c.add(p(f), 'Pflicht-Verweis fehlt.');
          continue;
        }
        if (!isInt(v)) {
          c.add(p(f), 'Verweis muss eine ganze Zahl sein.');
          continue;
        }
        if (!ids.get(ref.list)?.has(v)) c.add(p(f), `Verweist auf unbekannten Eintrag ${v} in „${ref.list}".`);
      }
      for (const combo of spec.unique ?? []) {
        const values = combo.map((f) => row[f]);
        if (values.some((v) => v == null)) continue; // NULL ist wie in PostgreSQL nie ein Duplikat
        const key = combo.join('+');
        const sig = JSON.stringify(values);
        const set = seen.get(key) ?? seen.set(key, new Set()).get(key)!;
        if (set.has(sig))
          c.add(p(combo[0]), `Doppelter Wert für (${combo.join(', ')}): ${values.map(String).join(' / ')}.`);
        else set.add(sig);
      }
    });
  }
  return c.issues;
}
