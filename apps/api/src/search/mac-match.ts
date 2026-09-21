/**
 * Reine Hilfsfunktionen der MAC-Suche (ohne Nest/Prisma, damit direkt testbar).
 */

/** Volle MAC-Adresse = 12 Hex-Zeichen. */
const MAC_HEX_LENGTH = 12;
/** Ab so vielen Hex-Zeichen (= 3 Oktette) gilt ein Begriff als MAC-Teilstück. */
const MIN_MAC_HEX = 6;

/** Oktett-Schreibweise mit EINEM Trennertyp: „00:11:22", „00-11-22-33" (auch mit offenem Ende „00:11:"). */
const OCTET_FORMAT = /^[0-9a-f]{1,2}(?:(:[0-9a-f]{1,2})+:?|(-[0-9a-f]{1,2})+-?)$/i;
/** Cisco-Schreibweise: Vierergruppen mit Punkt, letzte Gruppe darf unvollständig sein („0011.2233.44"). */
const CISCO_FORMAT = /^[0-9a-f]{4}(?:\.[0-9a-f]{4}){0,1}\.[0-9a-f]{1,4}$/i;
/** Ohne Trenner: nur Hex-Zeichen. */
const PLAIN_FORMAT = /^[0-9a-f]+$/i;

/** MAC-Adresse auf reine Hex-Ziffern in Kleinschreibung reduzieren („00:1A-2b.3c" -> „001a2b3c"). */
export function normalizeMac(value: string): string {
  return value.replace(/[^0-9a-fA-F]/g, '').toLowerCase();
}

/**
 * Sieht der Suchbegriff wie (ein Teil) einer MAC-Adresse aus?
 *
 * Bewusst eng gefasst, weil ein Treffer zwei zusätzliche Kandidatenabfragen
 * auslöst. Insbesondere gelten NICHT als MAC:
 *  - IPv4-Adressen („10.20.30.41"): der Punkt ist nur als Cisco-Trenner zwischen
 *    Vierergruppen erlaubt (xxxx.xxxx.xxxx),
 *  - reine Ziffernfolgen („2140", VLAN-/Raumnummern): ohne Trenner braucht es
 *    mindestens einen Buchstaben a–f – einzige Ausnahme ist die volle Länge von
 *    12 Zeichen („001122334455"), die praktisch nur eine MAC sein kann,
 *  - Bezeichnungen wie „D-214-02": mit „:"/„-" sind nur Gruppen aus 1–2 Zeichen zulässig.
 * Mindestens 6, höchstens 12 Hex-Zeichen.
 */
export function looksLikeMac(term: string): boolean {
  const t = term.trim();
  const hex = normalizeMac(t);
  if (hex.length < MIN_MAC_HEX || hex.length > MAC_HEX_LENGTH) return false;
  if (OCTET_FORMAT.test(t) || CISCO_FORMAT.test(t)) return true;
  if (!PLAIN_FORMAT.test(t)) return false;
  return /[a-f]/i.test(t) || t.length === MAC_HEX_LENGTH;
}

/**
 * Serverseitiger Vorfilter für MAC-Spalten in beliebiger Schreibweise: Die ersten
 * beiden Hex-Zeichen des (normalisierten) Suchbegriffs müssen im gespeicherten Wert
 * direkt oder durch genau einen Trenner getrennt vorkommen. Notwendige, nicht
 * hinreichende Bedingung – der genaue Vergleich erfolgt danach normalisiert in JS.
 */
export function macPrefilterVariants(macTerm: string): string[] {
  const [a, b] = [macTerm[0], macTerm[1]];
  return [`${a}${b}`, `${a}:${b}`, `${a}-${b}`, `${a}.${b}`];
}
