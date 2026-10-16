import type { SnmpRecord } from '../common/snmp/snmp-credentials';

// Kleine, zustandslose Helfer rund um SNMP/Topologie, die von mehreren Modulen
// (Switches, Topologie) gemeinsam genutzt werden.

/** Portnamen fuer den Abgleich SNMP <-> Datenbank normalisieren (Gross/Klein, Leerzeichen). */
export function normPortName(name: string | null | undefined): string {
  return (name ?? '').trim().toLowerCase();
}

/** Discovery protocols may report Cisco's long or abbreviated interface name. */
export function normDiscoveryPortName(name: string | null | undefined): string {
  return normPortName(name)
    .replace(/^gigabitethernet(?=\d)/, 'gi')
    .replace(/^tengigabitethernet(?=\d)/, 'te')
    .replace(/^fastethernet(?=\d)/, 'fa')
    .replace(/^ethernet(?=\d)/, 'eth');
}

/**
 * Effektive SNMP-Zugangsdaten eines Switches: erbt der Switch den Mandanten-
 * Standard und ist einer hinterlegt, gilt dieser – sonst die eigenen Felder.
 * (Die Management-IP bleibt immer die des Switches.)
 */
export function effectiveSnmpRecord<T extends SnmpRecord & { snmpInherit: boolean }>(
  sw: T,
  tenantDefault: SnmpRecord | null | undefined,
): SnmpRecord {
  return sw.snmpInherit && tenantDefault ? tenantDefault : sw;
}

/**
 * Fuehrt `fn` fuer alle Elemente aus, aber hoechstens `limit` gleichzeitig
 * (z.B. SNMP-Abfragen: nicht 200 Switche auf einmal anstossen). Fehler werden
 * nicht abgefangen – `fn` muss sie selbst behandeln, sonst bricht alles ab.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, () => worker());
  await Promise.all(workers);
  return results;
}
