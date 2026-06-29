// Vorgegebene Rack-Geräte-Kategorien (isBuiltin). Wird beim Anlegen eines
// Mandanten geseedet; identisch zum Backfill in der Migration add_rack_devices.
export const DEFAULT_RACK_DEVICE_CATEGORIES: { name: string; color: string }[] = [
  { name: 'Firewall', color: '#c62828' },
  { name: 'Router', color: '#6a1b9a' },
  { name: 'USV', color: '#2e7d32' },
  { name: 'Server', color: '#00838f' },
  { name: 'Storage/NAS', color: '#5d4037' },
  { name: 'KVM/Konsole', color: '#455a64' },
  { name: 'Fachboden', color: '#757575' },
  { name: 'Blende', color: '#9e9e9e' },
  { name: 'Kabelmanagement', color: '#546e7a' },
  { name: 'Rangierpanel', color: '#8d6e63' },
  { name: 'Sonstiges', color: '#607d8b' },
];
