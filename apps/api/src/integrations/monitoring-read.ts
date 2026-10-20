import { BadRequestException } from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import * as http from 'node:http';
import * as https from 'node:https';
import { isProbeableIpv4 } from '../common/ip/ipv4';
export const MONITORING_PROVIDERS = ['PRTG', 'ZABBIX', 'CHECKMK', 'LIBRENMS'] as const;
export type MonitoringProvider = typeof MONITORING_PROVIDERS[number];
export type MonitoringRow = { externalId: string; name: string; ipAddress: string | null; observation: string };
export type MonitoringSource = { provider: MonitoringProvider; baseUrl: string; allowHttp: boolean; username?: string; ownedFields: string[] };
export function monitoringUrl(base: string, allowHttp: boolean) {
  let url: URL; try { url = new URL(base); } catch { throw new BadRequestException('Ungültige Monitoring-URL.'); }
  if (!['https:', ...(allowHttp ? ['http:'] : [])].includes(url.protocol) || url.username || url.password || url.hash || url.search || url.href.length > 1000) throw new BadRequestException('HTTPS-Basis-URL ohne Zugangsdaten, Abfrageparameter oder Fragment verwenden. HTTP muss ausdrücklich erlaubt sein.');
  url.pathname = url.pathname.replace(/\/+$/, '') + '/'; return url;
}
/** Fixed endpoints, DNS pinned to validated IPv4, TLS verification always on, no redirects. */
export async function readMonitoring(source: MonitoringSource, token: string, ca?: string): Promise<MonitoringRow[]> {
  const url = monitoringUrl(source.baseUrl, source.allowHttp);
  const addresses = isIP(url.hostname) === 4 ? [{ address: url.hostname }] : await lookup(url.hostname, { all: true, family: 4 }).catch(() => { throw new BadRequestException('Monitoring-Hostname kann nicht aufgelöst werden.'); });
  if (!addresses.length || addresses.some(a => !isProbeableIpv4(a.address))) throw new BadRequestException('Monitoring-Ziel muss eine zulässige IPv4-Adresse besitzen.');
  const headers: Record<string, string> = { Accept: 'application/json' };
  let body: string | undefined;
  if (source.provider === 'PRTG') { url.pathname += 'api/table.json'; url.search = new URLSearchParams({ content: 'devices', columns: 'objid,device,host,status', count: '501', apitoken: token }).toString(); }
  if (source.provider === 'ZABBIX') { url.pathname += 'api_jsonrpc.php'; headers.Authorization = `Bearer ${token}`; headers['Content-Type'] = 'application/json-rpc'; body = JSON.stringify({ jsonrpc: '2.0', method: 'host.get', params: { output: ['hostid', 'host', 'name', 'status'], selectInterfaces: ['ip', 'dns', 'useip'], limit: 501 }, id: 1 }); }
  if (source.provider === 'CHECKMK') { url.pathname += 'domain-types/host_config/collections/all'; headers.Authorization = `Bearer ${source.username} ${token}`; }
  if (source.provider === 'LIBRENMS') { url.pathname += 'api/v0/devices'; headers['X-Auth-Token'] = token; }
  const data = await new Promise<unknown>((resolve, reject) => {
    const fail = () => reject(new BadRequestException('Monitoring-Abruf fehlgeschlagen. URL, Leseberechtigung, Zertifikat und Netzwerk prüfen.'));
    const request = (url.protocol === 'https:' ? https : http).request(url, { method: body ? 'POST' : 'GET', family: 4, headers, ca, rejectUnauthorized: true, lookup: (_host, _options, callback) => callback(null, addresses[0].address, 4) }, response => {
      if (response.statusCode !== 200) { response.destroy(); fail(); return; }
      const parts: Buffer[] = []; let size = 0;
      response.on('data', (chunk: Buffer) => { size += chunk.length; if (size > 3 * 1024 * 1024) { response.destroy(); fail(); } else parts.push(chunk); });
      response.on('error', fail); response.on('end', () => { try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch { fail(); } });
    });
    const timeout = setTimeout(() => { request.destroy(); fail(); }, 30000);
    request.on('close', () => clearTimeout(timeout)); request.on('error', fail);
    request.end(body);
  });
  return normalizeMonitoring(source.provider, data);
}
export function normalizeMonitoring(provider: MonitoringProvider, value: unknown): MonitoringRow[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('Ungültige Monitoring-Antwort.');
  const data = value as Record<string, unknown>;
  const items = data[provider === 'ZABBIX' ? 'result' : provider === 'CHECKMK' ? 'value' : 'devices'];
  if (data.error || !Array.isArray(items) || items.length > 500 || typeof data.treesize === 'number' && data.treesize > items.length || typeof data.count === 'number' && data.count > items.length || data.next || Array.isArray(data.links) && data.links.some(link => !!link && typeof link === 'object' && (link as { rel?: unknown }).rel === 'next')) throw new BadRequestException('Unvollständige oder zu große Antwort: maximal 500 Hosts pro Quelle. Quelle vor dem Abruf eingrenzen.');
  const rows = items.map((item: unknown): MonitoringRow => {
    if (!item || typeof item !== 'object') throw new BadRequestException('Ungültiger Monitoring-Host.');
    const r = item as Record<string, unknown>;
    const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
    const interfaces = Array.isArray(r.interfaces) ? r.interfaces.map(record) : [];
    const ext = provider === 'PRTG' ? r.objid : provider === 'ZABBIX' ? r.hostid : provider === 'CHECKMK' ? r.id : r.device_id;
    const name = provider === 'PRTG' ? r.device : provider === 'ZABBIX' ? r.name || r.host : provider === 'CHECKMK' ? r.id : r.sysName || r.hostname;
    const ip = provider === 'PRTG' ? r.host : provider === 'ZABBIX' ? interfaces.find(i => String(i.useip) === '1')?.ip : provider === 'CHECKMK' ? record(record(r.extensions).attributes).ipaddress : r.ip;
    if (!['string', 'number'].includes(typeof ext) || String(ext).length > 255 || typeof name !== 'string' || !name.trim() || name.length > 255) throw new BadRequestException('Host-ID oder Name fehlt in der Monitoring-Antwort.');
    // Configuration availability/enabled flags are never presented as measured live link status.
    const observation = provider === 'ZABBIX' ? String(r.status) === '0' ? 'Überwachung aktiviert' : 'Überwachung deaktiviert' : provider === 'CHECKMK' ? 'Konfigurierter Host' : String(r.status ?? 'Unbekannt').replace(/<[^>]*>/g, '').slice(0, 100);
    return { externalId: String(ext), name: name.trim(), ipAddress: typeof ip === 'string' && isProbeableIpv4(ip) ? ip : null, observation };
  });
  if (new Set(rows.map(r => r.externalId)).size !== rows.length) throw new BadRequestException('Doppelte externe Host-IDs.');
  return rows;
}
