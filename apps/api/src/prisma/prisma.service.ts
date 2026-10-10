import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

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
