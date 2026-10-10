import { useQuery } from '@tanstack/react-query';
import { Navigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { QueryState } from '../components/QueryState';
export function ObjectLink() {
  const [params] = useSearchParams(); const path = params.get('path') ?? '';
  const q = useQuery({ queryKey: ['object-link', path], queryFn: async () => (await api.get<{ path: string; tenantId: number }>('/search/resolve', { params: { path } })).data });
  return <QueryState query={q}>{result => <Navigate replace to={result.path + '?tenant=' + result.tenantId} />}</QueryState>;
}
