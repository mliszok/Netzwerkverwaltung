import type { Room } from '../types';
import type { DocumentationStatus } from '../components/DocumentationCard';
import { queryScope } from '../api/queryScope';
export interface WalkthroughState { active: boolean; checked: Record<string, string>; notes: Record<string, string>; note: string; fingerprint: string; version?: string }
export interface OfflineRoom { key: string; room: Room; status: DocumentationStatus; draft: WalkthroughState; userName: string; tenantName: string; preparedAt: string; expiresAt: string; modifiedAt?: string }
export const offlineKey = (roomId: number) => `nv_offline_${queryScope.key}_${roomId}`;
export function readOfflineRoom(key: string): OfflineRoom | null {
  try { const value = JSON.parse(localStorage.getItem(key) ?? 'null') as OfflineRoom | null; return value && value.key === key && new Date(value.expiresAt) > new Date() ? value : null; } catch { return null; }
}
export function offlineRooms() {
  try { return Object.keys(localStorage).filter(key => key.startsWith('nv_offline_')).map(readOfflineRoom).filter((value): value is OfflineRoom => !!value); } catch { return []; }
}
export function clearOfflineRooms() {
  try { for (const key of Object.keys(localStorage)) if (key.startsWith('nv_offline_')) localStorage.removeItem(key); } catch { /* no persistent storage */ }
}
export async function prepareOfflineRoom(record: OfflineRoom) {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) throw new Error('Offline-Vorbereitung benötigt HTTPS oder localhost und einen Browser mit Service Worker.');
  if (import.meta.env.DEV) throw new Error('Offline-Vorbereitung benötigt den produktiven Web-Build.');
  await import('../pages/OfflineWalkthrough');
  const registration = await navigator.serviceWorker.register('/offline-sw.js');
  await navigator.serviceWorker.ready;
  if (!registration.active && !registration.waiting) throw new Error('Offline-Speicher konnte nicht aktiviert werden.');
  const cache = await caches.open('nv-offline-shell-v1');
  const assets = performance.getEntriesByType('resource').map(entry => entry.name).filter(name => { const url = new URL(name); return url.origin === location.origin && url.pathname.startsWith('/assets/'); });
  await cache.addAll([...new Set(['/', '/offline', ...assets])]);
  const raw = JSON.stringify(record);
  localStorage.setItem(record.key, raw);
  if (localStorage.getItem(record.key) !== raw) throw new Error('Der Browser konnte die Offline-Kopie nicht speichern.');
}
