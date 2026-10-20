import { BadRequestException, Injectable } from '@nestjs/common';
import { AsyncLocalStorage } from 'async_hooks';

export interface TenantStore {
  tenantId: number | null;
  isAdmin: boolean;
  userId: number;
  /** Korrelations-ID des Requests (für strukturierte Logs / Fehlersuche). */
  requestId: string | null;
  approvedChangeCreatorId?: number | null;
}

/**
 * Hält den aktuell ausgewählten Mandanten pro Request bereit (über
 * AsyncLocalStorage), damit Services Queries scopen können, ohne dass jede
 * Controller-/Service-Signatur die tenantId durchreichen muss.
 *
 * Der Kontext wird von der TenantContextMiddleware mit run() eröffnet
 * (mutierbarer Store) und vom TenantGuard via set() befüllt – run() in einer
 * Middleware ist zuverlaessiger als enterWith() in einem Guard.
 */
@Injectable()
export class TenantContext {
  private readonly als = new AsyncLocalStorage<TenantStore>();

  /** Oeffnet einen frischen Kontext für den Request. */
  run(cb: () => void) {
    this.als.run({ tenantId: null, isAdmin: false, userId: 0, requestId: null }, cb);
  }

  /** Befüllt den aktuellen Kontext (durch den Guard). */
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

  get userId(): number | null {
    return this.als.getStore()?.userId || null;
  }
  get approvedChangeCreatorId(): number | null { return this.als.getStore()?.approvedChangeCreatorId ?? null; }

  get requestId(): string | null {
    return this.als.getStore()?.requestId ?? null;
  }

  /** Liefert die aktive tenantId oder wirft, wenn kein Mandant gewählt ist. */
  requireTenantId(): number {
    const id = this.tenantId;
    if (id == null) {
      throw new BadRequestException('Kein Mandant ausgewählt (Header X-Tenant-Id fehlt).');
    }
    return id;
  }
}
