import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { concatMap } from 'rxjs/operators';
import { AuditService } from '../../audit/audit.module';
import { NO_AUDIT_KEY } from '../decorators/no-audit.decorator';
import { AUDIT_ACTION_KEY, type AuditActionType } from '../decorators/audit-action.decorator';
import { AUDIT_OBJECT_KEY, type AuditIdContext, type AuditObjectMeta } from '../decorators/audit-object.decorator';

const METHOD_ACTION: Record<string, AuditActionType> = {
  POST: 'CREATE',
  PUT: 'UPDATE',
  PATCH: 'UPDATE',
  DELETE: 'DELETE',
};

// Controller, deren Mutationen bereits an anderer Stelle (detaillierter)
// protokolliert werden bzw. nie geloggt werden duerfen. Nur ein explizites
// @AuditObject am HANDLER hat Vorrang (z.B. PATCH /ports/bulk). Ein @AuditObject
// auf KLASSEN-Ebene schreibt lediglich den Objekttyp fest und hebt das
// Ueberspringen NICHT auf – sonst wuerden Login/Refresh (AuthController) geloggt.
const SKIP_CONTROLLERS = new Set(['PortsController', 'AuthController']);

// Deny-by-default: Schlüssel, deren Name (case-insensitive) eines dieser Muster
// enthält, werden maskiert – rekursiv über alle Verschachtelungsebenen. Deckt u.a.
// password/passwordHash/currentPassword, refreshToken/accessToken sowie die
// SNMP-Secrets community/authKey/privKey ab (DSGVO B3).
const SECRET_KEY_PATTERNS = ['pass', 'secret', 'token', 'key', 'community', 'credential', 'otp', 'recovery', 'verifier'];

function isSecretKey(key: string): boolean {
  const k = key.toLowerCase();
  return SECRET_KEY_PATTERNS.some((p) => k.includes(p));
}

// Groessenbegrenzung der Audit-Payloads: Importe (CSV bis 1 MB) und Backups
// (JSON bis 5 MB) duerfen nicht 1:1 im Auditlog landen. Rohdaten-Felder (csv)
// werden nur als Zeichenzahl abgelegt, lange Strings gekuerzt und zu grosse
// Gesamt-Payloads auf eine Zusammenfassung reduziert.
const RAW_DATA_KEYS = new Set(['csv', 'content', 'configuration', 'xml']);
const MAX_STRING_LENGTH = 2_000;
const MAX_PAYLOAD_CHARS = 16_000;

function truncateString(value: string): string {
  if (value.length <= MAX_STRING_LENGTH) return value;
  return `${value.slice(0, MAX_STRING_LENGTH)} … [gekürzt, ${value.length} Zeichen gesamt]`;
}

/** Maskiert rekursiv alle als geheim erkannten Felder und kuerzt lange Strings. */
function sanitizeValue(value: unknown): unknown {
  if (typeof value === 'string') return truncateString(value);
  if (Array.isArray(value)) return value.map(sanitizeValue);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (isSecretKey(key)) {
        out[key] = '***';
      } else if (RAW_DATA_KEYS.has(key.toLowerCase()) && typeof val === 'string') {
        out[key] = `<${val.length} Zeichen>`;
      } else {
        out[key] = sanitizeValue(val);
      }
    }
    return out;
  }
  return value;
}

/**
 * Bereitet einen Request-Body/Wert fuer das Auditlog auf: Secrets maskieren,
 * lange Strings kuerzen, Rohdaten (csv) nur als Zeichenzahl, zu grosse Payloads
 * auf eine Zusammenfassung reduzieren. Nicht-Objekte -> undefined.
 * Als reine Funktion exportiert (Unit-Tests).
 */
export function sanitizeAuditPayload(body: unknown): unknown {
  if (!body || typeof body !== 'object') return undefined;
  const cleaned = sanitizeValue(body);
  let size = 0;
  try {
    size = JSON.stringify(cleaned)?.length ?? 0;
  } catch {
    return undefined;
  }
  if (size <= MAX_PAYLOAD_CHARS) return cleaned;
  return {
    _truncated: `Payload für das Auditlog gekürzt (${size} Zeichen)`,
    keys: Array.isArray(cleaned) ? `Array(${cleaned.length})` : Object.keys(cleaned as object),
  };
}

/** Normalisiert die Rueckgabe von `idFrom` auf eine Liste gueltiger IDs. */
function toIdList(value: unknown): Array<string | number> {
  const raw = Array.isArray(value) ? value : [value];
  return raw.filter((v): v is string | number => (typeof v === 'string' && v !== '') || typeof v === 'number');
}

/**
 * Protokolliert jede erfolgreiche schreibende Anfrage (POST/PATCH/PUT/DELETE)
 * zentral im Auditlog. Objekttyp kommt aus `@AuditObject` (Handler vor Klasse),
 * sonst wie bisher aus dem Controller-Namen; die ID aus `idFrom`, der Antwort
 * (`result.id`) oder dem Routen-Parameter `:id`. GETs werden nur mit explizitem
 * `@AuditAction('EXPORT')` erfasst. Payloads werden maskiert und in der Groesse
 * begrenzt (s. sanitize). Fehler beim Schreiben des Logs duerfen die eigentliche
 * Anfrage nie zum Scheitern bringen.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly audit: AuditService,
    private readonly reflector: Reflector,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();

    const targets = [context.getHandler(), context.getClass()];
    // Per @NoAudit() markierte Endpoints (z.B. reine Status-Refreshes) auslassen.
    const noAudit = this.reflector.getAllAndOverride<boolean>(NO_AUDIT_KEY, targets);
    if (noAudit) return next.handle();

    const req = context.switchToHttp().getRequest();
    // Aktion aus der HTTP-Methode ableiten, per @AuditAction() überschreibbar
    // (z.B. Aktions-POST = UPDATE statt CREATE, GET-Export = EXPORT).
    const override = this.reflector.getAllAndOverride<AuditActionType>(AUDIT_ACTION_KEY, targets);
    const action = override ?? METHOD_ACTION[req.method as string];
    const controller = context.getClass().name;
    // Objekttyp: expliziter Decorator (Handler gewinnt vor Klasse), sonst
    // Controller-Name ohne Suffix – bestehende Werte bleiben damit stabil.
    const meta = this.reflector.getAllAndOverride<AuditObjectMeta | undefined>(AUDIT_OBJECT_KEY, targets);
    const handlerMeta = this.reflector.get<AuditObjectMeta | undefined>(AUDIT_OBJECT_KEY, context.getHandler());
    if (!action || (SKIP_CONTROLLERS.has(controller) && !handlerMeta)) return next.handle();

    const objectType = meta?.objectType ?? controller.replace(/Controller$/, '');
    const userId: number | undefined = req.user?.id;
    const paramId: string | undefined = req.params?.id;
    const method = req.method as string;
    // Body erst maskieren, wenn tatsaechlich ein Eintrag geschrieben wird (lazy):
    // grosse Bodies (Backup-Import bis 5 MB) sollen nicht umsonst durchlaufen werden.
    const rawBody = method === 'DELETE' || method === 'GET' ? undefined : req.body;

    return next.handle().pipe(
      concatMap(async (result) => {
        const ctx: AuditIdContext = { result, req };
        // Mit idFrom ist ausschliesslich dessen Ergebnis massgeblich: undefined/leer
        // -> kein Eintrag, einzelne ID -> ein Eintrag, Array -> ein Eintrag je ID.
        // Ohne idFrom: result.id, sonst Routen-Parameter :id, sonst kein Eintrag.
        let objectIds: Array<string | number> = [];
        if (meta?.options.idFrom) {
          try {
            objectIds = toIdList(meta.options.idFrom(ctx));
          } catch {
            objectIds = [];
          }
        } else {
          const resultId =
            result && typeof result === 'object' && 'id' in result ? (result as { id: unknown }).id : undefined;
          objectIds = toIdList(resultId ?? paramId);
        }
        if (objectIds.length === 0) return result;
        let newValue: unknown;
        if (meta?.options.newValueFrom) {
          try {
            newValue = sanitizeAuditPayload(meta.options.newValueFrom(ctx));
          } catch {
            newValue = sanitizeAuditPayload(rawBody);
          }
        } else {
          newValue = sanitizeAuditPayload(rawBody);
        }
        for (const objectId of objectIds) {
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
