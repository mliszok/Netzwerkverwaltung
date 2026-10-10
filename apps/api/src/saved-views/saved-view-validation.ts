/**
 * Reine Prüflogik für gespeicherte Ansichten (benannte Filter je Listenseite).
 *
 * Bewusst ohne Nest-/Prisma-Abhängigkeiten: `scope`, `name` und `state` kommen
 * vom Client und werden sowohl beim Anlegen als auch beim Ändern geprüft – die
 * Logik ist damit einzeln testbar (saved-view-validation.spec.ts).
 */

/**
 * Erlaubte Seiten. Feste Liste statt Freitext, damit der Client keine beliebigen
 * Schlüssel anlegen kann (die Tabelle waechst sonst unkontrolliert und eine
 * verschriebene Seite faende ihre Ansichten nie wieder).
 */
export const SAVED_VIEW_SCOPES = ['devices', 'outlets', 'switches', 'patchpanels', 'vlans', 'racks', 'ipam', 'ipam-occupancy', 'ipam-reservations'] as const;

export type SavedViewScope = (typeof SAVED_VIEW_SCOPES)[number];

export function isSavedViewScope(value: unknown): value is SavedViewScope {
  return typeof value === 'string' && (SAVED_VIEW_SCOPES as readonly string[]).includes(value);
}

/** Obergrenze für den Namen – er steht in einem Dropdown, nicht in einem Fließtext. */
export const VIEW_NAME_MAX = 60;

// eslint-disable-next-line no-control-regex -- gewollt: Steuerzeichen aus Client-Eingaben entfernen
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

/**
 * Namen vereinheitlichen: getrimmt, innere Folgen von Leerraum (auch Zeilen-
 * umbrüche/Tabs) auf ein Leerzeichen reduziert. So kollidieren „Etage 1" und
 * „Etage  1 " zuverlässig mit der Unique-Bedingung, statt als zwei fast gleiche
 * Einträge nebeneinander zu stehen. `null` = nicht verwendbar (leer, zu lang
 * oder kein String).
 */
export function normalizeViewName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  // Steuerzeichen entfernen, restlichen Leerraum zusammenfassen.
  const cleaned = value.replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim();
  if (cleaned === '' || cleaned.length > VIEW_NAME_MAX) return null;
  return cleaned;
}

/**
 * Obergrenze für den Filterzustand. Der Inhalt ist formfrei (jede Seite kennt
 * andere Filter), deshalb begrenzt nur die Größe: 8 KB reichen für Suchbegriffe,
 * IDs und Schalter um Längen und verhindern, dass die Tabelle als Datenablage
 * missbraucht wird.
 */
export const VIEW_STATE_MAX_BYTES = 8 * 1024;

export type ViewStateCheck = { ok: true; bytes: number } | { ok: false; reason: 'type' | 'size'; bytes: number };

/**
 * `state` muss ein einfaches Objekt (Schlüssel → Wert) sein und darf serialisiert
 * VIEW_STATE_MAX_BYTES nicht überschreiten. Arrays und Einzelwerte werden
 * abgelehnt, damit der gespeicherte Zustand immer schlüsselweise gelesen werden
 * kann.
 */
export function checkViewState(value: unknown): ViewStateCheck {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, reason: 'type', bytes: 0 };
  }
  let json: string;
  try {
    json = JSON.stringify(value);
  } catch {
    // z.B. zyklische Struktur – kommt über JSON-Requests nicht vor, ist aber
    // billiger abzufangen als ein 500er.
    return { ok: false, reason: 'type', bytes: 0 };
  }
  if (json === undefined) return { ok: false, reason: 'type', bytes: 0 };
  const bytes = Buffer.byteLength(json, 'utf8');
  if (bytes > VIEW_STATE_MAX_BYTES) return { ok: false, reason: 'size', bytes };
  return { ok: true, bytes };
}
