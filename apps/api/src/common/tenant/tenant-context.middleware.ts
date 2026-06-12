import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { TenantContext } from './tenant-context.service';

/**
 * Eröffnet pro Request einen TenantContext (AsyncLocalStorage). Läuft vor den
 * Guards; der TenantGuard befüllt den Store anschliessend mit dem aktiven
 * Mandanten. run() umschliesst next(), damit der Kontext bis in die Handler/
 * Services propagiert.
 */
@Injectable()
export class TenantContextMiddleware implements NestMiddleware {
  constructor(private readonly ctx: TenantContext) {}

  use(_req: Request, _res: Response, next: NextFunction) {
    this.ctx.run(() => next());
  }
}
