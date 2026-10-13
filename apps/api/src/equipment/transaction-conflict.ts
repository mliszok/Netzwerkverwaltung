import { ConflictException } from '@nestjs/common';
import { isRecord } from './validation';
/** Prisma 7's pg adapter may return the underlying error during COMMIT. */
export function equipmentTransactionError(error: unknown): never {
  if (
    isRecord(error) &&
    isRecord(error.cause) &&
    (error.cause.kind === 'TransactionWriteConflict' || ['40001', '40P01'].includes(String(error.cause.originalCode)))
  )
    throw new ConflictException(
      'Der Datenstand wurde gleichzeitig geändert. Bitte neu laden und die Änderung erneut prüfen.',
    );
  throw error;
}
