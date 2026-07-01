import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'crypto';
import { TenantContext } from '../tenant/tenant-context.service';
import { MetricsService } from '../metrics/metrics.service';

/**
 * Strukturiertes Request-Logging mit Korrelations-ID (P2 „Observability").
 *
 * - Übernimmt eine vom Reverse-Proxy gesetzte `X-Request-Id` oder erzeugt eine
 *   neue, legt sie im TenantContext ab (für Fehler-/Audit-Bezug) und spiegelt
 *   sie im Response-Header zurück.
 * - Loggt pro Request eine JSON-Zeile (Methode, Pfad, Status, Dauer, User,
 *   Mandant), maschinenlesbar für Log-Aggregation.
 * - Erhöht HTTP-Zähler (gesamt + 5xx-Fehler).
 *
 * Muss NACH der TenantContextMiddleware laufen, damit der ALS-Store bereits
 * geöffnet ist. Health-/Metrics-Pfade werden nicht geloggt (Monitoring-Rauschen).
 */
@Injectable()
export class HttpLoggerMiddleware implements NestMiddleware {
  constructor(
    private readonly ctx: TenantContext,
    private readonly metrics: MetricsService,
  ) {}

  use(req: Request, res: Response, next: NextFunction) {
    const incoming = req.header('x-request-id');
    const requestId = incoming && incoming.length <= 100 ? incoming : randomUUID();
    this.ctx.set({ requestId });
    res.setHeader('X-Request-Id', requestId);

    const start = process.hrtime.bigint();
    const path = req.originalUrl.split('?')[0];
    const isNoise = path === '/api/health' || path === '/api/health/metrics';

    res.on('finish', () => {
      this.metrics.inc('http_requests_total');
      if (res.statusCode >= 500) this.metrics.inc('http_errors_total');
      if (isNoise) return;

      const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
      const line = {
        ts: new Date().toISOString(),
        level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
        requestId,
        method: req.method,
        path,
        status: res.statusCode,
        durationMs: Math.round(durationMs),
        userId: this.ctx.userId,
        tenantId: this.ctx.tenantId,
      };
      // eslint-disable-next-line no-console
      console.log(JSON.stringify(line));
    });

    next();
  }
}
