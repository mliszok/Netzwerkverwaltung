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
  configured: boolean;
  currentVersion: string;
  updaterVersion?: string;
  latest?: ReleaseSummary | null;
  updateAvailable: boolean;
  lastCheckedAt?: string | null;
  job?: UpdateJob | null;
  message?: string;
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
