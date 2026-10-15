import { PrismaService } from '../prisma/prisma.service';

/** Nur aus einer bereits autorisierten NAS-/Container-Konsole, kein HTTP-Endpunkt. */
export async function unlockAdministrator(prisma: PrismaService, email: string) {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } });
  if (!user || user.role !== 'ADMIN') throw new Error('Kein Administratorkonto mit dieser E-Mail gefunden.');
  await prisma.$transaction([
    prisma.loginProtection.deleteMany({ where: { key: `user:${user.id}` } }),
    prisma.securityEvent.create({ data: { userId: user.id, kind: 'recovery_unlock' } }),
  ]);
}

if (require.main === module) {
  const [email, confirmation, ...extra] = process.argv.slice(2);
  if (!email || confirmation !== '--confirm' || extra.length) {
    console.error('Verwendung: node dist/src/maintenance/unlock-account.js <Admin-E-Mail> --confirm');
    process.exitCode = 2;
  } else {
    const prisma = new PrismaService();
    void unlockAdministrator(prisma, email)
      .then(() => console.log('Anmeldepause zurückgesetzt. Passwort und MFA bleiben erforderlich.'))
      .catch((error) => {
        console.error(error instanceof Error ? error.message : 'Entsperren fehlgeschlagen.');
        process.exitCode = 1;
      })
      .finally(() => prisma.$disconnect());
  }
}
