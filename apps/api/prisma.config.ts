import { config as loadEnv } from 'dotenv';
import { defineConfig, env } from 'prisma/config';

// Verbindungs-URL liegt seit Prisma 7 nicht mehr im Schema, sondern hier.
// Die npm-Skripte injizieren die Variablen ueber `dotenv -e ../../.env`; zur
// Sicherheit laden wir die Root-.env auch direkt (ueberschreibt nichts).
loadEnv({ path: '../../.env' });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'ts-node prisma/seed.ts',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});
