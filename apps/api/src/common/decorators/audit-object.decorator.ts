import { SetMetadata } from '@nestjs/common';

export const AUDIT_OBJECT_KEY = 'auditObject';

/** Kontext, aus dem eine Objekt-ID fuer den Audit-Eintrag abgeleitet werden kann. */
export interface AuditIdContext {
  /** Rueckgabewert des Handlers (bereits aufgeloest). */
  result: unknown;
  /** Express-Request (params, body, query). */
  req: { params?: Record<string, string>; body?: unknown; query?: Record<string, unknown> };
}

export interface AuditObjectOptions {
  /**
   * Liefert die Objekt-ID(s) fuer den Audit-Eintrag und ersetzt die Standard-
   * ableitung (`result.id`, sonst Routen-Parameter `:id`) vollstaendig:
   * `undefined`/null/leer -> KEIN Eintrag, einzelne ID -> ein Eintrag, Array ->
   * ein Eintrag je ID. Noetig fuer Endpunkte ohne `:id`/`result.id` (Bulk-
   * Aktionen, Importe, Mandanten-Standardwerte, Reihenfolge-Aenderungen).
   * Ein explizites @AuditObject am HANDLER hebt zudem die SKIP_CONTROLLERS-
   * Ausnahme des Interceptors auf (z.B. PATCH /ports/bulk im sonst uebersprungenen
   * PortsController). Auf Klassen-Ebene legt es nur den Objekttyp fest.
   */
  idFrom?: (ctx: AuditIdContext) => string | number | Array<string | number> | null | undefined;
  /**
   * Optional: eigener `newValue` fuer den Eintrag (statt des Request-Bodys),
   * z.B. Zaehler eines Imports/Purges. Wird wie der Body maskiert (Secrets).
   */
  newValueFrom?: (ctx: AuditIdContext) => unknown;
}

export interface AuditObjectMeta {
  objectType: string;
  options: AuditObjectOptions;
}

/**
 * Expliziter Audit-Objekttyp fuer einen Controller oder Handler, z. B.
 * `@AuditObject('Switches')`. Ersetzt die fragile Ableitung aus dem Klassennamen
 * des Controllers (`IpamController` -> "Ipam"). Handler-Metadaten ueberschreiben
 * Klassen-Metadaten.
 *
 * Achtung: Bestehende objectType-Werte (z.B. 'Switches', 'Users', 'Outlets',
 * 'Devices', 'Racks') werden vom Frontend (HistoryPanel) und von der Benutzer-
 * Anonymisierung abgefragt – nicht umbenennen.
 */
export const AuditObject = (objectType: string, options: AuditObjectOptions = {}) =>
  SetMetadata<string, AuditObjectMeta>(AUDIT_OBJECT_KEY, { objectType, options });
