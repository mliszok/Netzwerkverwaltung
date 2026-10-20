import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

export interface ReleaseSummary {
  version: string;
  name?: string;
  publishedAt?: string;
  notes?: string;
  url?: string;
}

export interface UpdateJob {
  id: string;
  state: 'idle' | 'queued' | 'running' | 'success' | 'failed';
  stage?: string;
  message?: string;
  fromVersion?: string;
  toVersion?: string;
  startedAt?: string;
  finishedAt?: string;
  backupPath?: string;
}

export interface UpdateStatus {
  source?: { mode: string; repository: string; registry: string; namespace: string; verifyAttestations: boolean; hasToken: boolean };
  configured: boolean;
  currentVersion: string;
  updaterVersion?: string;
  latest?: ReleaseSummary | null;
  updateAvailable: boolean;
  lastCheckedAt?: string | null;
  job?: UpdateJob | null;
  message?: string;
}

/**
 * Ist die Meldung eines fehlgeschlagenen Laufs gegenstandslos?
 *
 * Der Updater haelt den letzten Auftrag dauerhaft in seiner Statusdatei. Zielte
 * er auf eine Version, die inzwischen laeuft oder sogar schon ueberholt ist
 * (etwa nach einem Update ueber die Kommandozeile), waere die Fehlermeldung
 * irrefuehrend: Sie stuende neben "Die Installation ist auf dem neuesten Stand".
 */
export function isObsoleteFailure(job: UpdateJob | null | undefined, currentVersion: string | undefined): boolean {
  const target = parseVersion(job?.toVersion);
  const current = parseVersion(currentVersion);
  if (!target || !current) return false;
  for (let i = 0; i < 3; i += 1) {
    if (target[i] !== current[i]) return target[i] < current[i];
  }
  return true;
}

function parseVersion(value: string | undefined): [number, number, number] | undefined {
  const parts = (value ?? '').split('.');
  if (parts.length !== 3) return undefined;
  const numbers = parts.map((part) => (/^[0-9]+$/.test(part) ? Number(part) : NaN));
  if (numbers.some(Number.isNaN)) return undefined;
  return [numbers[0], numbers[1], numbers[2]];
}

export const systemUpdateQueryKey = ['system-update'] as const;

export function useSystemUpdateStatus(enabled = true) {
  return useQuery({
    queryKey: systemUpdateQueryKey,
    queryFn: async () => (await api.get<UpdateStatus>('/system/update')).data,
    enabled,
    staleTime: 60_000,
    retry: 1,
    refetchInterval: (query) => {
      const state = query.state.data?.job?.state;
      return state === 'queued' || state === 'running' ? 3_000 : 60_000;
    },
  });
}
