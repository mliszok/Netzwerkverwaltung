import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { databaseContext } from './database-context';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    // Seit Prisma 7 verbindet sich der Client ueber einen Driver-Adapter
    // statt ueber die im Schema hinterlegte URL. Die Pool-Optionen haerten
    // das Standardverhalten von `pg` ab (sonst: unendlicher Connect-Timeout
    // und kein Fehler-Handler -> haengende Requests bzw. Prozess-Crash).
    super({
      // Verschluesselte SNMP-Secrets (AES-GCM-Ciphertext) nie ungefragt ausliefern:
      // Sie werden global aus allen Switch-Ergebnissen entfernt und nur dort per
      // explizitem `select` geladen, wo sie entschluesselt werden (SNMP-Abfragen).
      omit: {
        changeRequest: { payloadEnc: true },
        switch: { snmpCommunityEnc: true, snmpV3AuthKeyEnc: true, snmpV3PrivKeyEnc: true },
        user: { mfaSecretEnc: true, mfaPendingEnc: true, mfaRecoveryHashes: true, mfaLastCounter: true, oidcIssuer: true, oidcSubject: true },
      },
      adapter: new PrismaPg(
        {
          connectionString: process.env.DATABASE_URL,
          max: 10, // max. gleichzeitige Verbindungen pro Instanz
          connectionTimeoutMillis: 10_000, // statt 0 (unendlich): nach 10s Fehler
          idleTimeoutMillis: 30_000, // idle-Verbindungen nach 30s schliessen
          maxLifetimeSeconds: 1_800, // Verbindungen nach 30 min recyceln
        },
        {
          onPoolError: (err) => console.error('[pg pool] Fehler:', err),
        },
      ),
    });
    return new Proxy(this, {
      get(target, property, receiver) {
        const context = databaseContext.getStore(), transaction = context?.transaction;
        if (transaction) {
          if (property === '$transaction') return (operation: ((tx: typeof transaction) => unknown) | Promise<unknown>[]) =>
            typeof operation === 'function' ? Promise.resolve(operation(transaction)) : Promise.all(operation);
          if (typeof property === 'string' && !property.startsWith('_') && property in transaction) {
            const value = Reflect.get(transaction, property);
            if (typeof value === 'function') return (...args: unknown[]) => Promise.resolve(context?.validate?.()).then(() => value.apply(transaction, args));
            if (value && typeof value === 'object' && !property.startsWith('$')) return new Proxy(value, {
              get(delegate, operation) {
                const method = Reflect.get(delegate, operation);
                return typeof method === 'function' ? (...args: unknown[]) => Promise.resolve(context?.validate?.()).then(() => method.apply(delegate, args)) : method;
              },
            });
            return value;
          }
        }
        return Reflect.get(target, property, receiver);
      },
    });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    // Schliesst die Verbindung und den darunterliegenden pg-Pool sauber –
    // sonst bleiben offene Handles (z.B. in Tests / beim Shutdown) zurueck.
    await this.$disconnect();
  }
}
