import { Navigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { QueryState } from '../components/QueryState';
import type { Equipment } from '../components/equipment/types';
export function EquipmentObjectLink() {
  const { kind, id } = useParams();
  const q = useQuery({
    queryKey: ['equipment', 'object', kind, id],
    queryFn: async () => (await api.get<Equipment>(`/equipment/object/${kind}/${id}`)).data,
  });
  return (
    <QueryState query={q} backTo="/equipment" backLabel="Zum Inventar">
      {(e) => <Navigate to={`/equipment/${e.id}`} replace />}
    </QueryState>
  );
}
