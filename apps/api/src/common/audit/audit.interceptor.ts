import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { concatMap } from 'rxjs/operators';
import { AuditService } from '../../audit/audit.module';

const METHOD_ACTION: Record<string, 'CREATE' | 'UPDATE' | 'DELETE'> = {
  POST: 'CREATE',
  PUT: 'UPDATE',
  PATCH: 'UPDATE',
  DELETE: 'DELETE',
};

// Controller, deren Mutationen bereits an anderer Stelle (detaillierter)
// protokolliert werden bzw. nie geloggt werden duerfen.
const SKIP_CONTROLLERS = new Set(['PortsController', 'AuthController']);

// Felder, die niemals im Auditlog landen duerfen.
const SECRET_KEYS = new Set([
  'password',
  'passwordHash',
  'currentPassword',
  'newPassword',
  'token',
  'refreshToken',
  'accessToken',
]);

function sanitize(body: unknown): Record<string, unknown> | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
    out[key] = SECRET_KEYS.has(key) ? '***' : value;
  }
  return out;
}

/**
 * Protokolliert jede erfolgreiche schreibende Anfrage (POST/PATCH/PUT/DELETE)
 * zentral im Auditlog. Objekttyp wird aus dem Controller abgeleitet, die ID aus
 * der Antwort bzw. dem Routen-Parameter. Fehler beim Schreiben des Logs duerfen
 * die eigentliche Anfrage nie zum Scheitern bringen.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly audit: AuditService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();

    const req = context.switchToHttp().getRequest();
    const action = METHOD_ACTION[req.method as string];
    const controller = context.getClass().name;
    if (!action || SKIP_CONTROLLERS.has(controller)) return next.handle();

    const objectType = controller.replace(/Controller$/, '');
    const userId: number | undefined = req.user?.id;
    const paramId: string | undefined = req.params?.id;
    const newValue = req.method === 'DELETE' ? undefined : sanitize(req.body);

    return next.handle().pipe(
      concatMap(async (result) => {
        const resultId =
          result && typeof result === 'object' && 'id' in result
            ? (result as { id: unknown }).id
            : undefined;
        const objectId = (resultId ?? paramId) as string | number | undefined;
        if (objectId != null) {
          try {
            await this.audit.log({ userId, objectType, objectId, action, newValue });
          } catch {
            // Audit-Fehler bewusst verschlucken – die Anfrage bleibt erfolgreich.
          }
        }
        return result;
      }),
    );
  }
}
