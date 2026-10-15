import type { AuditEntry } from '../types';
import { labelAuditObjectType } from './labels';
const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const version = (value: unknown): string | undefined =>
  typeof value === 'string' && /^v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(value.trim())
    ? value.trim().replace(/^v/, '')
    : undefined;

/** Namen aus dem protokollierten Zustand erhalten auch gelöschte Objekte lesbar. */
export function auditObjectLabel(entry: AuditEntry): string {
  const update = systemUpdateLabel(entry);
  if (update) return update;
  for (const value of [entry.newValue, entry.oldValue]) {
    const snapshot = object(value);
    const name = [snapshot.displayName, snapshot.hostname, snapshot.name, snapshot.label].find(v => typeof v === 'string' && v.trim());
    if (name) return `${labelAuditObjectType(entry.objectType)} · ${String(name)}`;
  }
  return `${labelAuditObjectType(entry.objectType)} #${entry.objectId}`;
}
/** Alte Update-Einträge haben nur die Zielversion; keine Ausgangsversion erfinden. */
export function systemUpdateLabel(entry: Pick<AuditEntry, 'objectType' | 'oldValue' | 'newValue'>): string | undefined {
  if (entry.objectType !== 'SystemUpdate') return undefined;
  const after = object(entry.newValue),
    before = object(entry.oldValue),
    job = object(after.job);
  const from = version(after.fromVersion) ?? version(job.fromVersion) ?? version(before.version);
  const to = version(after.toVersion) ?? version(job.toVersion) ?? version(after.version);
  if (from && to) return `Update von Version ${from} → Version ${to}`;
  if (to) return `Update auf Version ${to}`;
  if (from) return `Systemupdate von Version ${from}`;
  return 'Systemupdate';
}
