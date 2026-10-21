import { vi } from 'vitest';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of } from 'rxjs';
import type { AuditService } from '../../audit/audit.module';
import { AuditObject } from '../decorators/audit-object.decorator';
import { AuditInterceptor, sanitizeAuditPayload } from './audit.interceptor';

describe('sanitizeAuditPayload', () => {
  it('liefert undefined für Nicht-Objekte', () => {
    expect(sanitizeAuditPayload(undefined)).toBeUndefined();
    expect(sanitizeAuditPayload(null)).toBeUndefined();
    expect(sanitizeAuditPayload('text')).toBeUndefined();
    expect(sanitizeAuditPayload(42)).toBeUndefined();
  });

  it('maskiert geheime Felder rekursiv (deny-by-default über Namensmuster)', () => {
    const out = sanitizeAuditPayload({
      name: 'sw1',
      password: 'x',
      passwordHash: 'y',
      currentPassword: 'z',
      refreshToken: 't',
      apiKey: 'k',
      snmp: { community: 'public', authKey: 'a', privKey: 'p', version: 'v2c' },
      list: [{ credential: 'c', label: 'ok' }],
    }) as Record<string, unknown>;
    expect(out.name).toBe('sw1');
    for (const k of ['password', 'passwordHash', 'currentPassword', 'refreshToken', 'apiKey']) {
      expect(out[k]).toBe('***');
    }
    expect(out.snmp).toEqual({ community: '***', authKey: '***', privKey: '***', version: 'v2c' });
    expect(out.list).toEqual([{ credential: '***', label: 'ok' }]);
  });

  it('kürzt Strings über 2000 Zeichen mit Hinweis auf die Gesamtlänge', () => {
    const long = 'a'.repeat(2500);
    const out = sanitizeAuditPayload({ note: long, short: 'b'.repeat(2000) }) as Record<string, string>;
    expect(out.short).toHaveLength(2000);
    expect(out.note.startsWith('a'.repeat(2000))).toBe(true);
    expect(out.note).toContain('[gekürzt, 2500 Zeichen gesamt]');
    expect(out.note.length).toBeLessThan(2100);
  });

  it('legt Rohdaten-Felder (csv) nur als Zeichenzahl ab', () => {
    const out = sanitizeAuditPayload({ csv: 'a;b\n1;2', dryRun: true }) as Record<string, unknown>;
    expect(out).toEqual({ csv: '<7 Zeichen>', dryRun: true });
    // Groß-/Kleinschreibung des Schlüssels ist egal
    expect((sanitizeAuditPayload({ CSV: 'abc' }) as Record<string, unknown>).CSV).toBe('<3 Zeichen>');
  });

  it('reduziert zu große Gesamt-Payloads auf eine Zusammenfassung mit Schlüsselliste', () => {
    const big: Record<string, string> = {};
    for (let i = 0; i < 20; i++) big[`feld${i}`] = 'x'.repeat(1500); // 20 * 1500 > 16 000
    const out = sanitizeAuditPayload(big) as { _truncated: string; keys: unknown };
    expect(out._truncated).toMatch(/Payload für das Auditlog gekürzt \(\d+ Zeichen\)/);
    expect(out.keys).toEqual(Object.keys(big));
  });

  it('beschreibt bei zu großen Arrays die Länge statt der Schlüssel', () => {
    const big = Array.from({ length: 20 }, (_, i) => ({ id: i, text: 'x'.repeat(1500) }));
    const out = sanitizeAuditPayload(big) as { _truncated: string; keys: unknown };
    expect(out._truncated).toBeDefined();
    expect(out.keys).toBe('Array(20)');
  });

  it('lässt kleine, unkritische Payloads unverändert (tiefe Kopie)', () => {
    const input = { hostname: 'sw1', ports: [1, 2, 3], nested: { vlanId: 10, note: null } };
    const out = sanitizeAuditPayload(input);
    expect(out).toEqual(input);
    expect(out).not.toBe(input);
  });

  it('liefert undefined, wenn die Payload nicht JSON-serialisierbar ist (z.B. BigInt)', () => {
    expect(sanitizeAuditPayload({ big: BigInt(1) })).toBeUndefined();
  });
});

describe('AuditInterceptor – @AuditObject und SKIP_CONTROLLERS', () => {
  // Klassennamen sind maßgeblich: der Interceptor prüft context.getClass().name.
  @AuditObject('Auth')
  class AuthController {
    login() {}
  }
  @AuditObject('Ports')
  class PortsController {
    update() {}
    @AuditObject('Ports', { idFrom: (ctx) => (ctx.req.body as { ids: number[] }).ids })
    bulk() {}
  }
  @AuditObject('Racks')
  class RacksController {
    create() {}
    @AuditObject('RackPhoto')
    photo() {}
  }
  class LegacyThingsController {
    create() {}
  }

  const run = async (
    cls: new () => object,
    handlerName: string,
    req: Record<string, unknown>,
    result: unknown = { id: 7 },
  ) => {
    const log = vi.fn().mockResolvedValue(undefined);
    const interceptor = new AuditInterceptor({ log } as unknown as AuditService, new Reflector());
    const context = {
      getType: () => 'http',
      getHandler: () => (cls.prototype as Record<string, unknown>)[handlerName],
      getClass: () => cls,
      switchToHttp: () => ({ getRequest: () => ({ user: { id: 1 }, params: {}, ...req }) }),
    } as unknown as ExecutionContext;
    await lastValueFrom(interceptor.intercept(context, { handle: () => of(result) }));
    return log;
  };

  it('Klassen-Decorator hebt das Überspringen von AuthController NICHT auf', async () => {
    const log = await run(AuthController, 'login', { method: 'POST', body: { email: 'a@b.de' } });
    expect(log).not.toHaveBeenCalled();
  });

  it('Klassen-Decorator hebt das Überspringen von PortsController NICHT auf', async () => {
    const log = await run(PortsController, 'update', { method: 'PATCH', params: { id: '5' }, body: {} });
    expect(log).not.toHaveBeenCalled();
  });

  it('Handler-Decorator hat Vorrang vor SKIP_CONTROLLERS (PATCH /ports/bulk)', async () => {
    const log = await run(PortsController, 'bulk', { method: 'PATCH', body: { ids: [1, 2] } }, { count: 2 });
    expect(log).toHaveBeenCalledTimes(2);
    expect(log.mock.calls.map((c) => [c[0].objectType, c[0].objectId, c[0].action])).toEqual([
      ['Ports', 1, 'UPDATE'],
      ['Ports', 2, 'UPDATE'],
    ]);
  });

  it('nutzt den Objekttyp der Klasse, der Handler-Decorator gewinnt', async () => {
    const created = await run(RacksController, 'create', { method: 'POST', body: { name: 'R1' } });
    expect(created.mock.calls[0][0]).toMatchObject({ objectType: 'Racks', objectId: 7, action: 'CREATE', userId: 1 });
    const photo = await run(RacksController, 'photo', { method: 'POST', body: {} });
    expect(photo.mock.calls[0][0]).toMatchObject({ objectType: 'RackPhoto' });
  });

  it('leitet ohne Decorator den Objekttyp weiter aus dem Klassennamen ab', async () => {
    const log = await run(LegacyThingsController, 'create', { method: 'POST', body: {} });
    expect(log.mock.calls[0][0]).toMatchObject({ objectType: 'LegacyThings' });
  });

  it('protokolliert GET ohne @AuditAction nicht', async () => {
    const log = await run(RacksController, 'create', { method: 'GET' });
    expect(log).not.toHaveBeenCalled();
  });
});
