import { BadRequestException, Injectable } from '@nestjs/common';
import { AsyncLocalStorage } from 'async_hooks';

export interface TenantStore {
  tenantId: number | null;
  isAdmin: boolean;
  userId: number;
}

/**
 * Haelt den aktuell ausgewaehlten Mandanten pro Request bereit (ueber
 * AsyncLocalStorage), damit Services Queries scopen koennen, ohne dass jede
 * Controller-/Service-Signatur die tenantId durchreichen muss.
 *
 * Der Kontext wird von der TenantContextMiddleware mit run() eroeffnet
 * (mutierbarer Store) und vom TenantGuard via set() befuellt – run() in einer
 * Middleware ist zuverlaessiger als enterWith() in einem Guard.
 */
@Injectable()
export class TenantContext {
  private readonly als = new AsyncLocalStorage<TenantStore>();

  /** Oeffnet einen frischen Kontext fuer den Request. */
  run(cb: () => void) {
    this.als.run({ tenantId: null, isAdmin: false, userId: 0 }, cb);
  }

  /** Befuellt den aktuellen Kontext (durch den Guard). */
  set(store: Partial<TenantStore>) {
    const current = this.als.getStore();
    if (current) Object.assign(current, store);
  }

  get tenantId(): number | null {
    return this.als.getStore()?.tenantId ?? null;
  }

  get isAdmin(): boolean {
    return this.als.getStore()?.isAdmin ?? false;
  }

  /** Liefert die aktive tenantId oder wirft, wenn kein Mandant gewaehlt ist. */
  requireTenantId(): number {
    const id = this.tenantId;
    if (id == null) {
      throw new BadRequestException('Kein Mandant ausgewaehlt (Header X-Tenant-Id fehlt).');
    }
    return id;
  }
}
