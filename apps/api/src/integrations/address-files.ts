import { BadRequestException } from '@nestjs/common';
import { csvToRecords } from '../common/csv/csv';
import { intToIp, ipToInt } from '../common/ip/ipv4';
export const ADDRESS_FORMATS = ['CSV', 'BIND_A', 'ISC_DHCP'] as const;
export type AddressFormat = typeof ADDRESS_FORMATS[number];
export type AddressRecord = { ipAddress: string; hostname: string | null; macAddress: string | null; description: string | null };
export const validHostname = (s: string) => s.length <= 253 && /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.?$/.test(s);
export function normalizeAddress(row: Partial<AddressRecord>): AddressRecord {
  const ip = ipToInt(row.ipAddress ?? '');
  if (ip == null) throw new BadRequestException('Ungültige IPv4-Adresse im Import.');
  const hostname = row.hostname?.trim() || null, description = row.description?.trim() || null;
  const rawMac = row.macAddress?.trim().replace(/-/g, ':').toLowerCase() || null;
  if (hostname && !validHostname(hostname)) throw new BadRequestException('Ungültiger DNS-/DHCP-Hostname.');
  if (description && description.length > 1000) throw new BadRequestException('Beschreibung ist zu lang.');
  if (rawMac && !/^(?:[a-f0-9]{2}:){5}[a-f0-9]{2}$/.test(rawMac)) throw new BadRequestException('Ungültige MAC-Adresse; DHCP-Client-IDs ohne Ethernet-MAC werden nicht umgedeutet.');
  return { ipAddress: intToIp(ip), hostname, macAddress: rawMac, description };
}
export function parseAddressFile(text: string, format: AddressFormat) {
  if (Buffer.byteLength(text) > 1024 * 1024 || text.includes('\0')) throw new BadRequestException('Maximal 1 MB Textdatei.');
  const rows: AddressRecord[] = [], warnings: string[] = [];
  if (format === 'CSV') {
    for (const r of csvToRecords(text)) rows.push(normalizeAddress({ ipAddress: r.ipaddress ?? r.ip, hostname: r.hostname ?? r.name, macAddress: r.macaddress ?? r.clientid, description: r.description }));
  } else if (format === 'BIND_A') {
    let origin = '', skipped = 0;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.replace(/;.*/, '').trim();
      if (!line) continue;
      const directive = line.match(/^\$ORIGIN\s+(\S+)$/i);
      if (directive) { if (!validHostname(directive[1]) || !directive[1].endsWith('.')) throw new BadRequestException('$ORIGIN muss ein absoluter DNS-Name sein.'); origin = directive[1]; continue; }
      if (/^\$(?:INCLUDE|GENERATE)\b/i.test(line)) throw new BadRequestException('Externe Includes und generierte DNS-Einträge werden nicht ausgeführt.');
      const a = line.match(/^(\S+)\s+(?:(?:\d+[smhdw]?\s+)?IN\s+|\d+\s+)?A\s+(\S+)$/i);
      if (!a) { skipped++; continue; }
      if (/^\s/.test(raw)) throw new BadRequestException('A-Einträge mit ausgelassenem Namen zuerst mit explizitem Namen exportieren.');
      if (!origin && !a[1].endsWith('.')) throw new BadRequestException('Relative DNS-Namen benötigen eine explizite $ORIGIN-Zeile.');
      const hostname = a[1] === '@' ? origin : a[1].endsWith('.') ? a[1] : `${a[1]}.${origin}`;
      rows.push(normalizeAddress({ ipAddress: a[2], hostname: hostname.replace(/\.$/, '') }));
    }
    if (skipped) warnings.push(`${skipped} Zeilen ohne unterstützten, expliziten IPv4-A-Eintrag übersprungen (z. B. SOA, NS, AAAA oder CNAME).`);
  } else {
    const source = text.replace(/#[^\r\n]*/g, '');
    const hosts = [...source.matchAll(/\bhost\s+([A-Za-z0-9_.-]+)\s*\{([^{}]*)\}/g)];
    for (const host of hosts) {
      const ip = host[2].match(/\bfixed-address\s+([\d.]+)\s*;/), mac = host[2].match(/\bhardware\s+ethernet\s+([A-Fa-f0-9:]+)\s*;/);
      if (!ip || !mac || /\bfixed-address\s+[^;]*,/.test(host[2])) throw new BadRequestException('Jeder statische DHCP-Host benötigt genau eine IPv4-Adresse und Ethernet-MAC.');
      rows.push(normalizeAddress({ ipAddress: ip[1], hostname: host[1], macAddress: mac[1] }));
    }
    warnings.push('Nur statische host-Blöcke mit fixed-address und hardware ethernet; dynamische Leases, Pools und Serveroptionen werden nicht importiert.');
  }
  if (!rows.length || rows.length > 500) throw new BadRequestException('1 bis 500 unterstützte Einträge pro Import erforderlich.');
  if (new Set(rows.map(r => r.ipAddress)).size !== rows.length) throw new BadRequestException('Mehrere Einträge für dieselbe IPv4-Adresse.');
  const macs = rows.flatMap(r => r.macAddress ? [r.macAddress] : []);
  if (new Set(macs).size !== macs.length) throw new BadRequestException('Mehrere Reservierungen für dieselbe MAC-Adresse.');
  return { rows, warnings };
}
const csvCell = (value: string | null) => '"' + (value ?? '').replace(/^[=+@\-\t\r]/, "'$&").replace(/"/g, '""') + '"';
export function renderAddressFile(rows: AddressRecord[], format: AddressFormat) {
  const usable = rows.filter(r => ipToInt(r.ipAddress) != null && (format === 'CSV' || r.hostname && validHostname(r.hostname) && (format !== 'ISC_DHCP' || r.macAddress && /^(?:[a-f0-9]{2}:){5}[a-f0-9]{2}$/i.test(r.macAddress))));
  const text = format === 'CSV' ? 'ipAddress,hostname,macAddress,description\n' + usable.map(r => [r.ipAddress, r.hostname, r.macAddress, r.description].map(csvCell).join(',')).join('\n')
    : format === 'BIND_A' ? usable.map(r => `${r.hostname!.replace(/\.$/, '')}. IN A ${r.ipAddress}`).join('\n')
    : usable.map(r => `host ${r.hostname!.replace(/\.$/, '')} { hardware ethernet ${r.macAddress}; fixed-address ${r.ipAddress}; }`).join('\n');
  return { text: text + '\n', exported: usable.length, skipped: rows.length - usable.length, fileName: format === 'CSV' ? 'adressen.csv' : format === 'BIND_A' ? 'dns-a-records.zone' : 'dhcp-reservierungen.conf' };
}
