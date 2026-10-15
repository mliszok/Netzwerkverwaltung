import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { assertSecureEnv } from './common/config/validate-env';
import { TenantContext } from './common/tenant/tenant-context.service';
import { TenantContextMiddleware } from './common/tenant/tenant-context.middleware';
import { HttpLoggerMiddleware } from './common/logging/http-logger.middleware';
import { MetricsService } from './common/metrics/metrics.service';

async function bootstrap() {
  // Fail-Fast: Server gar nicht erst starten, wenn Pflicht-Secrets fehlen oder
  // (in Produktion) unsicher sind.
  assertSecureEnv();

  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(ConfigService);

  // SIGTERM/SIGINT (Container-Stop) sauber behandeln: laufende Requests
  // abschliessen, Prisma/pg-Pool ueber OnModuleDestroy schliessen.
  app.enableShutdownHooks();

  // Body-Limit explizit auf 5 MB setzen (Express-Default waere 100 kb). Noetig
  // fuer den JSON-Backup-Import groesserer Mandanten und den CSV-Import; gleicht
  // dem Rack-Foto-Limit. Begrenzt zugleich den Missbrauch (zu grosse Payloads).
  app.useBodyParser('json', { limit: '5mb' });
  app.useBodyParser('urlencoded', { limit: '5mb', extended: true });

  // Sicherheits-Header (DSGVO B6). crossOriginResourcePolicy auf "cross-origin",
  // damit die separat ausgelieferte SPA (andere Origin/Port) die API weiter
  // ansprechen darf; CORS regelt den eigentlichen Zugriff.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

  // Mandanten-Kontext (AsyncLocalStorage) pro Request eroeffnen – global als
  // Express-Middleware registriert (laeuft vor den Guards). Frueher ueber
  // MiddlewareConsumer.forRoutes('*'); global ist robuster gegenueber der
  // path-to-regexp-v8-Wildcard-Syntax in Express 5 / Nest 11.
  const tenantMiddleware = new TenantContextMiddleware(app.get(TenantContext));
  app.use(tenantMiddleware.use.bind(tenantMiddleware));

  // Strukturiertes Request-Logging + Korrelations-ID (P2 „Observability").
  // Nach der Tenant-Middleware, damit der ALS-Store bereits geöffnet ist.
  const httpLogger = new HttpLoggerMiddleware(app.get(TenantContext), app.get(MetricsService));
  app.use(httpLogger.use.bind(httpLogger));

  // Hinter dem nginx-Reverse-Proxy steht die echte Client-IP in
  // X-Forwarded-For; ohne trust proxy wuerde das Rate-Limit alle Nutzer als
  // eine IP zaehlen.
  app.getHttpAdapter().getInstance().set('trust proxy', Number(process.env.TRUST_PROXY_HOPS?.trim() || '1'));

  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  // Das Refresh-Token liegt in einem HttpOnly-Cookie. Fuer den getrennten
  // Vite-Dev-Server muessen Browser-Credentials daher per CORS erlaubt sein.
  // "*" reflektiert nur lokal die anfragende Origin; produktiv wird dieser Wert
  // von assertSecureEnv abgelehnt.
  const webOrigin = config.get<string>('WEB_ORIGIN', 'http://localhost:5173').trim();
  app.enableCors({
    origin:
      webOrigin === '*'
        ? true
        : webOrigin
            .split(',')
            .map((o) => o.trim())
            .filter(Boolean),
    credentials: true,
  });

  const port = config.get<number>('API_PORT', 3000);
  await app.listen(port);
  console.log(`API läuft auf http://localhost:${port}/api`);
}
// Startfehler (z.B. ungültige ENV, DB nicht erreichbar) sichtbar machen und den
// Prozess mit Fehlercode beenden, statt ein unbehandeltes Promise zu hinterlassen.
bootstrap().catch((err: unknown) => {
  console.error('API-Start fehlgeschlagen:', err);
  process.exit(1);
});
