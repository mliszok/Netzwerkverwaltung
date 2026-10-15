export type FieldKind =
  'text' | 'number' | 'boolean' | 'date' | 'choice' | 'url' | 'ip' | 'reference' | 'list' | 'measurement';
export interface EquipmentField {
  key: string;
  label: string;
  kind: FieldKind;
  section: string;
  required?: boolean;
  archived?: boolean;
  unit?: string;
  help?: string;
  defaultValue?: unknown;
  min?: number;
  max?: number;
  integer?: boolean;
  options?: string[];
  columns?: EquipmentField[];
  condition?: { field: string; equals: string | number | boolean };
  binding?: string;
}
export interface EquipmentCapabilities {
  networkPorts: boolean;
  vlans: boolean;
  snmp: boolean;
  lldp: boolean;
  power: boolean;
  kvm: boolean;
  console: boolean;
  telephony: boolean;
}
export const EMPTY_CAPABILITIES: EquipmentCapabilities = {
  networkPorts: false,
  vlans: false,
  snmp: false,
  lldp: false,
  power: false,
  kvm: false,
  console: false,
  telephony: false,
};
export const TARGETS = ['switch', 'rackdevice', 'device'] as const;
export const ENDPOINT_CATEGORIES = ['NETWORK', 'POWER', 'KVM', 'CONSOLE', 'TELEPHONY'] as const;
export const CONNECTORS: Record<string, string[]> = {
  NETWORK: ['RJ45', 'SFP', 'SFP+', 'SFP28', 'QSFP', 'QSFP28', 'LC', 'SC', 'WLAN', 'Sonstige'],
  POWER: ['C13', 'C14', 'C19', 'C20', 'Schuko', 'IEC309', 'Festanschluss', 'DC', 'Sonstige'],
  KVM: ['HDMI', 'DisplayPort', 'VGA', 'DVI', 'USB', 'PS/2', 'RJ45 (KVM)', 'Kombiniert', 'Sonstige'],
  CONSOLE: ['RJ45 (seriell)', 'DB9', 'USB', 'Sonstige'],
  TELEPHONY: ['SIP', 'RJ11', 'RJ45 (ISDN)', 'BNC', 'Sonstige'],
};
const f = (
  key: string,
  label: string,
  kind: FieldKind = 'text',
  section = 'Allgemein',
  extra: Partial<EquipmentField> = {},
): EquipmentField => ({ key, label, kind, section, ...extra });
const n = (key: string, label: string, unit?: string, section = 'Technik', extra: Partial<EquipmentField> = {}) =>
  f(key, label, 'number', section, { min: 0, ...(unit ? { unit } : {}), ...extra });
const ref = (key: string, label: string, section = 'Zuordnungen') => f(key, label, 'reference', section);
const list = (key: string, label: string, columns: EquipmentField[], section = 'Technik') =>
  f(key, label, 'list', section, { columns });
const measure = (key: string, label: string, unit: string) =>
  f(key, label, 'measurement', 'Messwerte', {
    unit,
    help: 'Messwert mit Quelle und Zeitpunkt; keine automatische Geräteabfrage.',
  });
export const FIELD_CATALOG: EquipmentField[] = [
  f('name', 'Bezeichnung', 'text', 'Allgemein', { binding: 'name', required: true }),
  ...[
    ['hostname', 'Hostname'],
    ['vendor', 'Hersteller'],
    ['model', 'Modell'],
    ['serialNumber', 'Seriennummer'],
    ['firmware', 'Firmware / Softwareversion'],
    ['description', 'Beschreibung'],
  ].map(([key, label]) => f(key, label, 'text', 'Allgemein', { binding: key })),
  f('inventoryNumber', 'Inventarnummer'),
  f('tags', 'Tags'),
  f('managementIp', 'Management-IP', 'ip', 'Verwaltung', { binding: 'managementIp' }),
  f('macAddress', 'MAC-Adresse', 'text', 'Verwaltung', { binding: 'macAddress' }),
  f('managementUrl', 'Verwaltungs-URL', 'url', 'Verwaltung'),
  f('credentialReference', 'Verweis auf Zugangsdaten', 'text', 'Verwaltung', {
    help: 'Bezeichnung oder Link zum Passwortmanager. Keine Passwörter in Inventarfeldern speichern; SNMP-Zugänge separat konfigurieren.',
  }),
  f('status', 'Betriebsstatus', 'choice', 'Betrieb', {
    binding: 'status',
    options: ['Aktiv', 'Geplant', 'Reserve', 'In Wartung', 'Defekt', 'Ersetzt', 'Außer Betrieb'],
    defaultValue: 'Aktiv',
  }),
  f('purpose', 'Zweck', 'text', 'Betrieb'),
  f('responsible', 'Verantwortlicher', 'text', 'Betrieb'),
  f('serviceProvider', 'Dienstleister', 'text', 'Betrieb'),
  f('criticality', 'Kritikalität', 'choice', 'Betrieb', {
    options: ['Normal', 'Hoch', 'Kritisch'],
    defaultValue: 'Normal',
  }),
  ...[
    ['purchasedAt', 'Anschaffung'],
    ['commissionedAt', 'Inbetriebnahme'],
    ['warrantyUntil', 'Garantieende'],
    ['maintenanceUntil', 'Wartungsende'],
    ['replacementAt', 'Geplante Ablösung'],
  ].map(([key, label]) =>
    f(key, label, 'date', 'Lebenszyklus', ['commissionedAt', 'warrantyUntil'].includes(key) ? { binding: key } : {}),
  ),
  f('mountMode', 'Einbauart', 'choice', 'Standort', {
    binding: 'mountMode',
    options: ['HE-belegend', 'Seitlich / 0U', 'Wandmontage', 'Freistehend', 'Virtuell'],
    defaultValue: 'HE-belegend',
  }),
  n('rackUnits', 'Bauhöhe', 'HE', 'Standort', {
    integer: true,
    max: 100,
    defaultValue: 1,
    binding: 'rackUnits',
    condition: { field: 'mountMode', equals: 'HE-belegend' },
  }),
  n('portCount', 'Netzwerkport-Anzahl', undefined, 'Anschlüsse', {
    integer: true,
    max: 512,
    defaultValue: 0,
    binding: 'portCount',
  }),
  n('sfpPortCount', 'Davon SFP-Ports', undefined, 'Anschlüsse', {
    integer: true,
    max: 512,
    defaultValue: 0,
    binding: 'sfpPortCount',
  }),
  n('wanPortCount', 'WAN-Ports (SD-RED)', undefined, 'Anschlüsse', {
    integer: true,
    max: 16,
    defaultValue: 1,
    binding: 'wanPortCount',
  }),
  f('portNamePattern', 'Port-Namensschema', 'text', 'Anschlüsse', {
    binding: 'portNamePattern',
    defaultValue: 'Port{n}',
    help: 'Platzhalter {n}, zum Beispiel LAN{n}. Änderungen betreffen nur neue Ports.',
  }),
  f('managed', 'Verwaltbar', 'boolean', 'Netzwerk', { defaultValue: true }),
  f('poeEnabled', 'PoE verfügbar', 'boolean', 'Netzwerk', { defaultValue: false }),
  f('poeStandard', 'PoE-Standard', 'choice', 'Netzwerk', {
    options: ['802.3af', '802.3at', '802.3bt', 'Passiv', 'Sonstige'],
    condition: { field: 'poeEnabled', equals: true },
  }),
  n('poeBudget', 'PoE-Gesamtbudget', 'W', 'Netzwerk', { condition: { field: 'poeEnabled', equals: true } }),
  ref('stackPeer', 'Stack / Verbund'),
  ref('haPeer', 'HA-Partner'),
  f('haRole', 'HA-Rolle', 'choice', 'Netzwerk', { options: ['Aktiv', 'Passiv', 'Aktiv/Aktiv', 'Einzelgerät'] }),
  f('licenseUntil', 'Lizenzende', 'date', 'Lebenszyklus'),
  f('provider', 'Provider', 'text', 'Anbindung'),
  f('contractId', 'Vertrags- / Anschlusskennung', 'text', 'Anbindung'),
  list(
    'wanLinks',
    'WAN-Anbindungen',
    [
      f('name', 'Bezeichnung'),
      f('technology', 'Anschlussart'),
      f('provider', 'Provider'),
      f('contract', 'Anschlusskennung'),
      ref('peer', 'Gegenstelle'),
    ],
    'Anbindung',
  ),
  list(
    'vpnTunnels',
    'VPN-Tunnel',
    [
      f('name', 'Bezeichnung'),
      ref('peer', 'Gegenstelle'),
      f('remoteNetwork', 'Entferntes Netz'),
      f('purpose', 'Zweck'),
    ],
    'Anbindung',
  ),
  f('connectionTechnology', 'Anschlussart', 'choice', 'Anbindung', {
    options: ['DSL', 'Glasfaser', 'Kabel', 'LTE', '5G', 'Sonstige'],
  }),
  f('simId', 'SIM / ICCID', 'text', 'Anbindung'),
  f('tariff', 'Tarif', 'text', 'Anbindung'),
  n('antennaCount', 'Antennenanschlüsse', undefined, 'Anbindung', { integer: true }),
  f('wifiStandard', 'WLAN-Standard', 'text', 'WLAN'),
  f('radioBands', 'Funkbänder', 'text', 'WLAN'),
  ref('controller', 'Controller', 'WLAN'),
  n('apCapacity', 'AP-Lizenzkapazität', undefined, 'WLAN', { integer: true }),
  f('deployment', 'Bereitstellung', 'choice', 'Technik', {
    options: ['Physisch', 'Virtuell'],
    defaultValue: 'Physisch',
  }),
  f('numberBlocks', 'Rufnummernblöcke', 'text', 'Telefonie'),
  n('extensionCapacity', 'Nebenstellenkapazität', undefined, 'Telefonie', { integer: true }),
  list(
    'sipTrunks',
    'SIP-Trunks',
    [
      f('name', 'Bezeichnung'),
      f('provider', 'Provider'),
      f('numberBlock', 'Rufnummernblock'),
      n('channels', 'Kanäle', undefined, 'Telefonie', { integer: true }),
    ],
    'Telefonie',
  ),
  ref('pbx', 'Telefonieanlage', 'Telefonie'),
  n('channelCount', 'Kanalanzahl', undefined, 'Telefonie', { integer: true }),
  f('upsTechnology', 'USV-Bauart', 'choice', 'Stromversorgung', {
    options: ['Offline', 'Line-interactive', 'Online / Doppelwandler', 'Sonstige'],
  }),
  n('ratedVA', 'Nennscheinleistung', 'VA', 'Stromversorgung'),
  n('ratedW', 'Nennwirkleistung', 'W', 'Stromversorgung'),
  n('inputVoltage', 'Eingangsspannung', 'V', 'Stromversorgung'),
  n('outputVoltage', 'Ausgangsspannung', 'V', 'Stromversorgung'),
  n('phases', 'Phasen', undefined, 'Stromversorgung', { integer: true, min: 1, max: 3 }),
  f('bypass', 'Bypass vorhanden', 'boolean', 'Stromversorgung'),
  f('batteryModel', 'Batteriemodell', 'text', 'Batterien'),
  n('batteryCount', 'Batterieanzahl', undefined, 'Batterien', { integer: true }),
  n('batteryVoltage', 'Batteriespannung', 'V', 'Batterien'),
  n('batteryCapacity', 'Batteriekapazität', 'Ah', 'Batterien'),
  f('batteryInstalledAt', 'Batterie eingebaut', 'date', 'Batterien'),
  f('batteryReplacedAt', 'Letzter Batteriewechsel', 'date', 'Batterien'),
  f('batteryReplaceAt', 'Nächster Batteriewechsel', 'date', 'Batterien'),
  ref('ups', 'Zugehörige USV', 'Batterien'),
  list(
    'batteryModules',
    'Batteriemodule',
    [ref('module', 'Modul'), f('model', 'Modell'), f('installedAt', 'Einbau', 'date')],
    'Batterien',
  ),
  f('lastTestAt', 'Letzter Test', 'date', 'Wartung'),
  f('testResult', 'Testergebnis', 'text', 'Wartung'),
  f('nextMaintenanceAt', 'Nächste Wartung', 'date', 'Wartung'),
  list(
    'runtimeTests',
    'Laufzeittests',
    [
      f('testedAt', 'Testdatum', 'date'),
      n('loadW', 'Last', 'W'),
      n('runtimeMinutes', 'Laufzeit', 'min'),
      f('result', 'Ergebnis'),
    ],
    'Wartung',
  ),
  measure('charge', 'Ladezustand', '%'),
  measure('remainingRuntime', 'Restlaufzeit', 'min'),
  measure('load', 'Last', '%'),
  measure('temperature', 'Temperatur', '°C'),
  measure('powerDraw', 'Leistungsaufnahme', 'W'),
  f('operatingState', 'Betriebszustand', 'choice', 'Stromversorgung', {
    options: ['Netzbetrieb', 'Batteriebetrieb', 'Bypass', 'Störung', 'Unbekannt'],
  }),
  f('pduMode', 'PDU-Funktionen', 'choice', 'Stromversorgung', {
    options: ['Basis', 'Messung gesamt', 'Messung je Ausgang', 'Schaltbar', 'Schaltbar mit Messung je Ausgang'],
  }),
  n('maxCurrent', 'Maximalstrom', 'A', 'Stromversorgung'),
  f('circuit', 'Stromkreis', 'text', 'Stromversorgung'),
  f('preferredFeed', 'Bevorzugte Einspeisung', 'choice', 'Stromversorgung', { options: ['A', 'B'] }),
  n('kvmChannels', 'Computerkanäle', undefined, 'KVM', { integer: true, max: 512, binding: 'endpointCount' }),
  n('consoleCount', 'Lokale Konsolen', undefined, 'KVM', { integer: true }),
  f('kvmIpAccess', 'KVM über IP', 'boolean', 'KVM'),
  f('videoConnector', 'Videoanschluss', 'choice', 'KVM', {
    options: ['HDMI', 'DisplayPort', 'VGA', 'DVI', 'Sonstige'],
  }),
  f('keyboardConnector', 'Tastatur / Maus', 'choice', 'KVM', { options: ['USB', 'PS/2', 'Sonstige'] }),
  list(
    'kvmComputers',
    'Computerkanäle / Adapter',
    [
      n('channel', 'Kanal', undefined, 'KVM', { integer: true }),
      ref('computer', 'Rechner'),
      f('adapter', 'Adaptermodell'),
      f('serial', 'Adapter-Seriennummer'),
      f('cableId', 'Kabelkennung'),
    ],
    'KVM',
  ),
  f('extenderRole', 'Extender-Rolle', 'choice', 'KVM', { options: ['Sender', 'Empfänger', 'Konsole'] }),
  ref('extenderPeer', 'Extender-Gegenstelle', 'KVM'),
  n('consolePorts', 'Serielle Konsolenports', undefined, 'Konsole', {
    integer: true,
    max: 512,
    binding: 'endpointCount',
  }),
  f('serialStandard', 'Schnittstellenstandard', 'choice', 'Konsole', {
    options: ['RS-232', 'RS-422', 'RS-485', 'USB'],
  }),
  n('baudRate', 'Baudrate', 'Bd', 'Konsole', { integer: true }),
  f('cpu', 'Prozessor', 'text', 'Server'),
  n('ramGB', 'Arbeitsspeicher', 'GB', 'Server'),
  f('os', 'Betriebssystem / Hypervisor', 'text', 'Server'),
  f('bmcIp', 'BMC / iLO / iDRAC-IP', 'ip', 'Server'),
  f('bmcUrl', 'BMC-Verwaltungs-URL', 'url', 'Server'),
  ref('host', 'Host / Hypervisor', 'Server'),
  ref('cluster', 'Cluster / Verbund', 'Server'),
  list(
    'powerSupplies',
    'Netzteile',
    [f('name', 'Bezeichnung'), n('ratedW', 'Leistung', 'W'), ref('supply', 'Versorgendes Gerät')],
    'Server',
  ),
  list(
    'networkInterfaces',
    'Netzwerkschnittstellen',
    [f('name', 'Bezeichnung'), f('mac', 'MAC-Adresse'), f('ip', 'IP-Adresse', 'ip'), f('speed', 'Geschwindigkeit')],
    'Netzwerk',
  ),
  list(
    'drives',
    'Laufwerke',
    [f('slot', 'Slot'), f('model', 'Modell'), f('serial', 'Seriennummer'), n('capacityGB', 'Kapazität', 'GB')],
    'Storage',
  ),
  n('usableCapacityGB', 'Nutzbare Kapazität', 'GB', 'Storage'),
  f('raid', 'RAID / Pool', 'text', 'Storage'),
  f('storageProtocols', 'Storage-Protokolle', 'text', 'Storage'),
  f('inputMedium', 'Eingangsmedium', 'text', 'Technik'),
  f('outputMedium', 'Ausgangsmedium', 'text', 'Technik'),
  f('speed', 'Geschwindigkeit', 'text', 'Technik'),
  n('poeLimit', 'PoE-Leistungsgrenze', 'W', 'Technik'),
  f('measurementKind', 'Messgröße', 'text', 'Sensorik'),
  f('measurementUnit', 'Messwerteinheit', 'text', 'Sensorik'),
  f('measurementLocation', 'Messort', 'text', 'Sensorik'),
  n('lowerLimit', 'Unterer Grenzwert', undefined, 'Sensorik', { min: undefined }),
  n('upperLimit', 'Oberer Grenzwert', undefined, 'Sensorik', { min: undefined }),
  measure('sensorValue', 'Aktueller Messwert', ''),
  n('powerInputCount', 'Stromeingänge / Netzteile', undefined, 'Anschlüsse', {
    integer: true,
    max: 512,
    defaultValue: 0,
    binding: 'endpointCount',
  }),
  n('powerOutputCount', 'Stromausgänge', undefined, 'Anschlüsse', {
    integer: true,
    max: 512,
    defaultValue: 0,
    binding: 'endpointCount',
  }),
  f('powerInputConnector', 'Steckerform Stromeingänge', 'choice', 'Anschlüsse', {
    binding: 'endpointConnector',
    options: CONNECTORS.POWER,
    defaultValue: 'C14',
    help: 'Standard für neu angelegte Eingänge. Vorhandene Anschlüsse behalten ihre individuelle Steckerform.',
  }),
  f('powerOutputConnector', 'Steckerform Stromausgänge', 'choice', 'Anschlüsse', {
    binding: 'endpointConnector',
    options: CONNECTORS.POWER,
    defaultValue: 'C13',
    help: 'Standard für neu angelegte Ausgänge. Vorhandene Anschlüsse behalten ihre individuelle Steckerform.',
  }),
];
const COMMON = [
  'name',
  'vendor',
  'model',
  'serialNumber',
  'inventoryNumber',
  'firmware',
  'description',
  'tags',
  'hostname',
  'managementIp',
  'macAddress',
  'managementUrl',
  'credentialReference',
  'mountMode',
  'rackUnits',
  'status',
  'purpose',
  'responsible',
  'serviceProvider',
  'criticality',
  'purchasedAt',
  'commissionedAt',
  'warrantyUntil',
  'maintenanceUntil',
  'replacementAt',
];
export interface EquipmentPreset {
  key: string;
  name: string;
  target: (typeof TARGETS)[number];
  icon: string;
  color: string;
  fields: EquipmentField[];
  capabilities: EquipmentCapabilities;
}
const preset = (
  key: string,
  name: string,
  target: EquipmentPreset['target'],
  keys: string[],
  capabilities: Partial<EquipmentCapabilities> = {},
  defaults: Record<string, unknown> = {},
): EquipmentPreset => ({
  key,
  name,
  target,
  icon: key,
  color: target === 'switch' ? '#1976d2' : '#607d8b',
  capabilities: { ...EMPTY_CAPABILITIES, ...capabilities },
  fields: [
    ...new Set([
      ...COMMON,
      ...keys,
      ...(key === 'vm' ? [] : ['powerInputCount', 'powerInputConnector']),
      ...(['ups', 'pdu', 'ats'].includes(key) ? ['powerOutputCount', 'powerOutputConnector'] : []),
    ]),
  ].map((fieldKey) => ({
    ...FIELD_CATALOG.find((field) => field.key === fieldKey)!,
    ...(fieldKey === 'mountMode' && target === 'device'
      ? {
          defaultValue: 'Freistehend',
          ...(!['server', 'storage'].includes(key)
            ? { options: key === 'vm' ? ['Virtuell'] : ['Freistehend', 'Wandmontage'] }
            : {}),
        }
      : {}),
    ...(fieldKey in defaults ? { defaultValue: defaults[fieldKey] } : {}),
  })),
});
const NET = ['portCount', 'sfpPortCount', 'portNamePattern', 'networkInterfaces'];
export const EQUIPMENT_PRESETS: EquipmentPreset[] = [
  preset(
    'switch',
    'Switch',
    'switch',
    [...NET, 'managed', 'stackPeer'],
    { networkPorts: true, vlans: true, snmp: true, lldp: true },
    { portCount: 48, portNamePattern: 'Gi1/0/{n}' },
  ),
  preset(
    'poe-switch',
    'PoE-Switch',
    'switch',
    [...NET, 'managed', 'stackPeer', 'poeEnabled', 'poeStandard', 'poeBudget'],
    { networkPorts: true, vlans: true, snmp: true, lldp: true },
    { portCount: 24, poeEnabled: true, portNamePattern: 'Gi1/0/{n}' },
  ),
  preset(
    'sd-red',
    'SD-RED',
    'switch',
    [...NET, 'wanPortCount', 'wanLinks', 'vpnTunnels', 'provider', 'contractId'],
    { networkPorts: true },
    { portCount: 4, portNamePattern: 'LAN{n}', vendor: 'Sophos' },
  ),
  preset(
    'firewall',
    'Firewall',
    'switch',
    [...NET, 'haPeer', 'haRole', 'licenseUntil', 'wanLinks', 'vpnTunnels'],
    { networkPorts: true, vlans: true, snmp: true },
    { portCount: 4 },
  ),
  preset(
    'router',
    'Router / VPN-Gateway',
    'switch',
    [...NET, 'wanLinks', 'vpnTunnels', 'provider', 'contractId'],
    { networkPorts: true, vlans: true, snmp: true },
    { portCount: 4 },
  ),
  preset(
    'modem',
    'Modem / ONT / Mobilfunkrouter',
    'switch',
    [...NET, 'connectionTechnology', 'provider', 'contractId', 'simId', 'tariff', 'antennaCount'],
    { networkPorts: true },
    { portCount: 1 },
  ),
  preset(
    'access-point',
    'Access Point',
    'device',
    ['wifiStandard', 'radioBands', 'controller', 'networkInterfaces', 'poeEnabled', 'poeStandard', 'poeLimit'],
    {},
    { mountMode: 'Wandmontage' },
  ),
  preset(
    'wlan-controller',
    'WLAN-Controller',
    'switch',
    [...NET, 'deployment', 'apCapacity', 'licenseUntil', 'haPeer'],
    { networkPorts: true, snmp: true },
    { portCount: 2 },
  ),
  preset(
    'pbx',
    'Telefonieanlage',
    'switch',
    [...NET, 'deployment', 'numberBlocks', 'extensionCapacity', 'sipTrunks', 'licenseUntil', 'host'],
    { networkPorts: true, telephony: true },
    { portCount: 1 },
  ),
  preset(
    'voip-gateway',
    'VoIP-Gateway / SBC',
    'switch',
    [...NET, 'pbx', 'channelCount', 'sipTrunks', 'provider'],
    { networkPorts: true, telephony: true },
    { portCount: 2 },
  ),
  preset(
    'ups',
    'USV',
    'rackdevice',
    [
      'upsTechnology',
      'ratedVA',
      'ratedW',
      'inputVoltage',
      'outputVoltage',
      'phases',
      'bypass',
      'batteryModel',
      'batteryCount',
      'batteryModules',
      'batteryInstalledAt',
      'batteryReplacedAt',
      'batteryReplaceAt',
      'lastTestAt',
      'testResult',
      'nextMaintenanceAt',
      'runtimeTests',
      'charge',
      'remainingRuntime',
      'load',
      'temperature',
      'powerDraw',
      'operatingState',
    ],
    { power: true },
  ),
  preset('battery-module', 'USV-Batteriemodul', 'rackdevice', [
    'ups',
    'batteryModel',
    'batteryCount',
    'batteryVoltage',
    'batteryCapacity',
    'batteryInstalledAt',
    'batteryReplacedAt',
    'batteryReplaceAt',
  ]),
  preset(
    'pdu',
    'PDU / Stromleiste',
    'rackdevice',
    ['pduMode', 'inputVoltage', 'phases', 'maxCurrent', 'circuit', 'powerDraw'],
    { power: true },
    { mountMode: 'Seitlich / 0U' },
  ),
  preset('ats', 'ATS / Umschalter', 'rackdevice', ['preferredFeed', 'inputVoltage', 'maxCurrent', 'circuit'], {
    power: true,
  }),
  preset(
    'kvm',
    'KVM-Switch',
    'rackdevice',
    ['kvmChannels', 'consoleCount', 'kvmIpAccess', 'videoConnector', 'keyboardConnector', 'kvmComputers'],
    { kvm: true },
  ),
  preset(
    'kvm-extender',
    'KVM-Konsole / Extender',
    'rackdevice',
    ['extenderRole', 'extenderPeer', 'videoConnector', 'keyboardConnector'],
    { kvm: true },
  ),
  preset(
    'console-server',
    'Serieller Konsolenserver',
    'switch',
    [...NET, 'consolePorts', 'serialStandard', 'baudRate'],
    { networkPorts: true, console: true },
    { portCount: 1 },
  ),
  preset('server', 'Server / Hypervisor', 'device', [
    'cpu',
    'ramGB',
    'os',
    'bmcIp',
    'bmcUrl',
    'host',
    'cluster',
    'powerSupplies',
    'networkInterfaces',
  ]),
  preset(
    'rack-server',
    'Server / Hypervisor im Rack',
    'rackdevice',
    ['cpu', 'ramGB', 'os', 'bmcIp', 'bmcUrl', 'cluster', 'powerSupplies', 'networkInterfaces'],
    { power: true, kvm: true, console: true },
  ),
  preset(
    'vm',
    'Virtuelle Maschine / Appliance',
    'device',
    ['deployment', 'host', 'cpu', 'ramGB', 'os', 'networkInterfaces'],
    {},
    { mountMode: 'Virtuell', deployment: 'Virtuell' },
  ),
  preset('storage', 'NAS / Storage-System', 'device', [
    'drives',
    'usableCapacityGB',
    'raid',
    'storageProtocols',
    'networkInterfaces',
    'powerSupplies',
  ]),
  preset(
    'rack-storage',
    'NAS / Storage-System im Rack',
    'rackdevice',
    ['drives', 'usableCapacityGB', 'raid', 'storageProtocols', 'networkInterfaces', 'powerSupplies'],
    { power: true },
  ),
  preset('converter', 'Medienkonverter / PoE-Injektor', 'rackdevice', [
    'poeEnabled',
    'inputMedium',
    'outputMedium',
    'speed',
    'poeStandard',
    'poeLimit',
  ]),
  preset(
    'sensor',
    'Sensor / Überwachungsgerät',
    'device',
    ['measurementKind', 'measurementUnit', 'measurementLocation', 'lowerLimit', 'upperLimit', 'sensorValue'],
    {},
    { mountMode: 'Wandmontage' },
  ),
  preset('other', 'Sonstiges Infrastrukturgerät', 'rackdevice', []),
  ...[
    ['pc', 'PC'],
    ['notebook', 'Notebook'],
    ['printer', 'Drucker'],
    ['phone', 'Telefon'],
    ['camera', 'Kamera'],
    ['iot', 'IoT-Gerät'],
    ['endpoint', 'Sonstiges Endgerät'],
  ].map(([key, name]) => preset(key, name, 'device', [])),
  ...[
    ['shelf', 'Fachboden'],
    ['blank-panel', 'Blende'],
    ['cable-management', 'Kabelführung'],
    ['lacing-panel', 'Rangierpanel'],
  ].map(([key, name]) => ({
    ...preset(key, name, 'rackdevice', []),
    fields: ['name', 'description', 'vendor', 'model', 'serialNumber', 'mountMode', 'rackUnits'].map((field) => ({
      ...FIELD_CATALOG.find((f) => f.key === field)!,
    })),
  })),
];
