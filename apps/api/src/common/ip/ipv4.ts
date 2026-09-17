// Kleine, abhängigkeitsfreie IPv4-Helfer für die IP-Adressverwaltung (IPAM).
// Bewusst auf IPv4 beschränkt – reicht für die Doku-Anwendungsfälle.

/** Wandelt eine IPv4-Adresse in eine 32-Bit-Zahl um (oder null bei Ungültigkeit). */
export function ipToInt(ip: string): number | null {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = value * 256 + n;
  }
  // >>> 0 erzwingt vorzeichenlose 32-Bit-Interpretation.
  return value >>> 0;
}

/** Wandelt eine 32-Bit-Zahl zurück in eine IPv4-Adresse. */
export function intToIp(value: number): string {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255].join('.');
}

export interface ParsedCidr {
  prefix: number;
  network: number; // Netzadresse (32-Bit)
  broadcast: number; // Broadcast-Adresse (32-Bit)
  /** Anzahl nutzbarer Hostadressen (ohne Netz/Broadcast; /31 und /32 als Sonderfall). */
  usableHosts: number;
}

/** Parst „a.b.c.d/prefix" (IPv4). Gibt null bei ungültiger Eingabe zurück. */
export function parseCidr(cidr: string): ParsedCidr | null {
  const m = cidr.trim().match(/^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/);
  if (!m) return null;
  const base = ipToInt(m[1]);
  const prefix = Number(m[2]);
  if (base == null || prefix < 0 || prefix > 32) return null;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const network = (base & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  let usableHosts: number;
  if (prefix >= 31)
    usableHosts = 2 ** (32 - prefix); // /31, /32: alle Adressen nutzbar
  else usableHosts = 2 ** (32 - prefix) - 2;
  return { prefix, network, broadcast, usableHosts };
}

/** Prüft, ob eine IPv4-Adresse innerhalb eines geparsten CIDR-Bereichs liegt. */
export function ipInCidr(ip: string, parsed: ParsedCidr): boolean {
  const v = ipToInt(ip);
  if (v == null) return false;
  return v >= parsed.network && v <= parsed.broadcast;
}

/**
 * Prüft, ob eine IPv4-Adresse ein sinnvolles Ziel für einen Erreichbarkeits-
 * Test ist: gültige Unicast-Adresse, KEIN 0.0.0.0/8, Loopback (127/8),
 * Link-Local (169.254/16), Multicast (224/4) oder reservierter Bereich inkl.
 * Broadcast (240/4). Private Netze (10/8, 172.16/12, 192.168/16) sind erlaubt –
 * sie sind der Normalfall in einem internen LAN-Tool.
 */
export function isProbeableIpv4(ip: string): boolean {
  const v = ipToInt(ip);
  if (v == null) return false;
  const first = v >>> 24;
  if (first === 0 || first === 127) return false; // "this network" / Loopback
  if (first === 169 && ((v >>> 16) & 255) === 254) return false; // Link-Local
  if (first >= 224) return false; // Multicast (224-239) + reserviert/Broadcast (240-255)
  return true;
}
