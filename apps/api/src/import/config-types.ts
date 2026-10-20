export const CONFIG_FORMATS = [
  'CISCO_IOS',
  'ARUBA_AOS_S',
  'ARUBA_AOS_CX',
  'LANCOM_SX',
  'SOPHOS_SWITCH',
  'SOPHOS_SFOS',
  'UBIQUITI_SWITCH',
] as const;
export type ConfigFormat = (typeof CONFIG_FORMATS)[number];
export const MAX_CONFIG_BYTES = 1_000_000;
export const MAX_CONFIG_OBJECTS = 512;
export interface ConfigMessage {
  line: number;
  message: string;
}
export interface ConfigPort {
  name: string;
  line: number;
  description?: string | null;
  mode?: 'ACCESS' | 'TRUNK';
  untagged?: number | null;
  tagged?: number[];
}
export interface ConfigVlan {
  vlanId: number;
  name?: string;
  line: number;
}
export interface ParsedConfig {
  ports: ConfigPort[];
  vlans: ConfigVlan[];
  warnings: ConfigMessage[];
  errors: ConfigMessage[];
}
export function configPortKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/^gigabitethernet(?=\d)/, 'gi')
    .replace(/^(?:tengigabitethernet|10gigabitethernet)(?=\d)/, 'te')
    .replace(/^fastethernet(?=\d)/, 'fa')
    .replace(/^ethernet(?=\d)/, 'eth');
}

/** Bounded lists of numeric IDs; never expand an implicit "all". */
export function vlanList(text: string): number[] | undefined {
  const result = new Set<number>();
  for (const item of text.split(',')) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(item.trim());
    if (!match) return;
    const first = Number(match[1]),
      last = Number(match[2] ?? first);
    if (first < 1 || last > 4094 || last < first || last - first >= MAX_CONFIG_OBJECTS) return;
    for (let id = first; id <= last; id++) result.add(id);
    if (result.size > MAX_CONFIG_OBJECTS) return;
  }
  return [...result].sort((a, b) => a - b);
}

export function physicalPort(name: string): boolean {
  return (
    !/^(?:vlan|port-channel|portchannel|po\d|lag|trk|bridge|loopback|tunnel|mgmt|management)/i.test(name.trim()) &&
    /^(?:(?:gigabitethernet|tengigabitethernet|10gigabitethernet|fastethernet|ethernet|gi|te|fa|eth|ge|port)\s*)?\d+(?:\/\d+)*$|^[a-z]\d+$/i.test(
      name.trim(),
    )
  );
}

/** Interface ranges vary by platform; retain the prefix and expand only the final number. */
export function portList(text: string, prefix = ''): string[] | undefined {
  const result = new Set<string>();
  for (const raw of text.split(',')) {
    const item = raw.trim();
    const range = /^(.*?)(\d+)\s*-\s*(.*?)(\d+)$/.exec(item);
    if (range) {
      const base = range[1],
        endBase = range[3],
        first = Number(range[2]),
        last = Number(range[4]);
      if ((endBase && endBase !== base) || last < first || last - first >= MAX_CONFIG_OBJECTS) return;
      for (let n = first; n <= last; n++) result.add(prefix + base + n);
    } else result.add(prefix + item);
    if (result.size > MAX_CONFIG_OBJECTS) return;
  }
  if ([...result].some((name) => name.length > 100 || !physicalPort(name))) return;
  return [...result];
}
