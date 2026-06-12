import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { TenantContext } from './tenant-context.service';

/**
 * Eroeffnet pro Request einen TenantContext (AsyncLocalStorage). Laeuft vor den
 * Guards; der TenantGuard befuellt den Store anschliessend mit dem aktiven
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
