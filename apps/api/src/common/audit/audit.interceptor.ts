import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { concatMap } from 'rxjs/operators';
import { AuditService } from '../../audit/audit.module';
import { NO_AUDIT_KEY } from '../decorators/no-audit.decorator';
import { AUDIT_ACTION_KEY, type AuditActionType } from '../decorators/audit-action.decorator';

const METHOD_ACTION: Record<string, 'CREATE' | 'UPDATE' | 'DELETE'> = {
  POST: 'CREATE',
  PUT: 'UPDATE',
  PATCH: 'UPDATE',
  DELETE: 'DELETE',
};

// Controller, deren Mutationen bereits an anderer Stelle (detaillierter)
// protokolliert werden bzw. nie geloggt werden duerfen.
const SKIP_CONTROLLERS = new Set(['PortsController', 'AuthController']);

// Deny-by-default: Schlüssel, deren Name (case-insensitive) eines dieser Muster
// enthält, werden maskiert – rekursiv über alle Verschachtelungsebenen. Deckt u.a.
// password/passwordHash/currentPassword, refreshToken/accessToken sowie die
// SNMP-Secrets community/authKey/privKey ab (DSGVO B3).
const SECRET_KEY_PATTERNS = ['pass', 'secret', 'token', 'key', 'community', 'credential'];

function isSecretKey(key: string): boolean {
  const k = key.toLowerCase();
  return SECRET_KEY_PATTERNS.some((p) => k.includes(p));
}

/** Maskiert rekursiv alle als geheim erkannten Felder in Objekten und Arrays. */
function sanitizeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeValue);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      out[key] = isSecretKey(key) ? '***' : sanitizeValue(val);
    }
    return out;
  }
  return value;
}

function sanitize(body: unknown): unknown {
  if (!body || typeof body !== 'object') return undefined;
  return sanitizeValue(body);
}

/**
 * Protokolliert jede erfolgreiche schreibende Anfrage (POST/PATCH/PUT/DELETE)
 * zentral im Auditlog. Objekttyp wird aus dem Controller abgeleitet, die ID aus
 * der Antwort bzw. dem Routen-Parameter. Fehler beim Schreiben des Logs duerfen
 * die eigentliche Anfrage nie zum Scheitern bringen.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly audit: AuditService,
    private readonly reflector: Reflector,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();

    // Per @NoAudit() markierte Endpoints (z.B. reine Status-Refreshes) auslassen.
    const noAudit = this.reflector.getAllAndOverride<boolean>(NO_AUDIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (noAudit) return next.handle();

    const req = context.switchToHttp().getRequest();
    // Aktion aus der HTTP-Methode ableiten, per @AuditAction() überschreibbar
    // (z.B. Aktions-POST = UPDATE statt CREATE).
    const override = this.reflector.getAllAndOverride<AuditActionType>(AUDIT_ACTION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const action = override ?? METHOD_ACTION[req.method as string];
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
