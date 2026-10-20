import { AsyncLocalStorage } from 'node:async_hooks';
import type { Prisma } from '@prisma/client';

// An optional approval execution shares one transaction with all services,
// including services that normally open their own transaction.
export const databaseContext = new AsyncLocalStorage<{ transaction: Prisma.TransactionClient; validate?: () => Promise<void> }>();
