import { PrismaClient, Role } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcryptjs';
import {
  isStrongPassword,
  MIN_PASSWORD_LENGTH,
} from './common/validators/strong-password.validator';

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} muss gesetzt sein.`);
  return value;
}

async function main() {
  const email = required('INITIAL_ADMIN_EMAIL').toLowerCase();
  const name = required('INITIAL_ADMIN_NAME');
  const password = process.env.INITIAL_ADMIN_PASSWORD;
  if (!password) throw new Error('INITIAL_ADMIN_PASSWORD muss gesetzt sein.');
  const tenantName = process.env.INITIAL_TENANT_NAME?.trim() || 'Standard-Mandant';

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('INITIAL_ADMIN_EMAIL ist keine gueltige E-Mail-Adresse.');
  }
  if (!isStrongPassword(password)) {
    throw new Error(
      `INITIAL_ADMIN_PASSWORD ist zu schwach (mindestens ${MIN_PASSWORD_LENGTH} Zeichen und kein triviales Passwort).`,
    );
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 10_000,
    }),
  });

  try {
    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.$transaction(async (tx) => {
      // Verhindert, dass zwei parallele Erstaufrufe jeweils einen Admin anlegen.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(1420001)::text AS locked`;
      const userCount = await tx.user.count();
      if (userCount > 0) {
        throw new Error(
          'Bootstrap abgebrochen: Es existiert bereits mindestens ein Benutzer.',
        );
      }
      const tenant = await tx.tenant.create({
        data: { name: tenantName, patchPlanningEnabled: true },
      });
      await tx.user.create({
        data: {
          email,
          name,
          passwordHash,
          role: Role.ADMIN,
          defaultTenantId: tenant.id,
          tenants: { create: { tenantId: tenant.id } },
        },
      });
    });

    console.log(`Initialer Administrator ${email} wurde angelegt.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
