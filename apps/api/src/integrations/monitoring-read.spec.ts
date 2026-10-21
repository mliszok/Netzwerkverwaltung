import { vi } from 'vitest';
import { monitoringUrl, normalizeMonitoring, readMonitoring } from './monitoring-read';
import http from 'node:http';
vi.mock('node:http', async () => {
  const actual = await vi.importActual<typeof import('node:http')>('node:http');
  const request = vi.fn(() => { throw new Error('Unexpected real HTTP request in test'); });
  return { ...actual, request, default: { ...actual, request } };
});
import { PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';
describe('Monitoring adapters', () => {
  it('requires explicit HTTP opt-in and rejects credentials in URLs', () => {
    expect(() => monitoringUrl('http://monitor/', false)).toThrow();
    expect(() => monitoringUrl('https://user:pass@monitor/', false)).toThrow();
    expect(() => monitoringUrl('https://monitor/?token=private', false)).toThrow();
    expect(monitoringUrl('http://monitor/site/', true).pathname).toBe('/site/');
  });
  it('normalizes all providers without converting configuration flags to live device status', () => {
    expect(normalizeMonitoring('PRTG', { treesize: 1, devices: [{ objid: 4, device: 'PC', host: '192.0.2.4', status: 'Up' }] })[0]).toMatchObject({ externalId: '4', name: 'PC', observation: 'Up' });
    expect(normalizeMonitoring('ZABBIX', { result: [{ hostid: '4', name: 'PC', status: '0', interfaces: [{ useip: '1', ip: '192.0.2.4' }] }] })[0]).toMatchObject({ ipAddress: '192.0.2.4', observation: 'Überwachung aktiviert' });
    expect(normalizeMonitoring('CHECKMK', { value: [{ id: 'PC', extensions: { attributes: { ipaddress: '192.0.2.4' } } }] })[0]).toMatchObject({ name: 'PC', observation: 'Konfigurierter Host' });
    expect(normalizeMonitoring('LIBRENMS', { devices: [{ device_id: 4, hostname: 'PC', ip: '192.0.2.4', status: 1 }] })[0].externalId).toBe('4');
  });
  it('rejects truncated lists, errors and duplicate identifiers', () => {
    expect(() => normalizeMonitoring('ZABBIX', { error: { message: 'secret' }, result: [] })).toThrow();
    expect(() => normalizeMonitoring('PRTG', { treesize: 2, devices: [] })).toThrow();
    expect(() => normalizeMonitoring('LIBRENMS', { devices: [{ device_id: 1, hostname: 'one' }, { device_id: 1, hostname: 'two' }] })).toThrow();
  });
  it('pins the validated target and rejects redirects without following them or exposing API tokens', async () => {
    let statusCode = 200;
    const spy = vi.mocked(http.request).mockImplementation(((url: URL, options: http.RequestOptions, callback: (response: http.IncomingMessage) => void) => {
      expect(url.hostname).toBe('192.0.2.4'); expect(options.family).toBe(4);
      const lookup = options.lookup as (host: string, options: object, cb: (error: Error | null, ip: string, family: number) => void) => void;
      lookup('ignored.example', {}, (error, ip, family) => { expect(error).toBeNull(); expect(ip).toBe('192.0.2.4'); expect(family).toBe(4); });
      const connection = new EventEmitter() as EventEmitter & { end: () => void; destroy: () => void };
      connection.destroy = () => { connection.emit('close'); };
      connection.end = () => { process.nextTick(() => { const response = new PassThrough() as unknown as http.IncomingMessage; response.statusCode = statusCode; callback(response); (response as unknown as PassThrough).end(JSON.stringify({ result: [] })); connection.emit('close'); }); };
      return connection as unknown as http.ClientRequest;
    }) as typeof http.request);
    const source = { provider: 'ZABBIX' as const, baseUrl: 'http://192.0.2.4/', allowHttp: true, ownedFields: [] };
    try {
      expect(await readMonitoring(source, 'PRIVATE_TEST_TOKEN')).toEqual([]);
      statusCode = 302;
      await expect(readMonitoring(source, 'PRIVATE_TEST_TOKEN')).rejects.toThrow('Monitoring-Abruf fehlgeschlagen');
      expect(spy).toHaveBeenCalledTimes(2);
      await expect(readMonitoring({ ...source, baseUrl: 'http://127.0.0.1/' }, 'PRIVATE_TEST_TOKEN')).rejects.toThrow('zulässige IPv4');
      expect(spy).toHaveBeenCalledTimes(2);
    } finally { spy.mockRestore(); }
  });
});
