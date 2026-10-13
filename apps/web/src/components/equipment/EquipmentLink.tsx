import { Link as RouterLink } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@mui/material';
import { api } from '../../api/client';
import type { Equipment } from './types';
export function EquipmentLink({ kind, objectId }: { kind: string; objectId: number }) {
  const q = useQuery({
    queryKey: ['equipment', 'object', kind, objectId],
    queryFn: async () => (await api.get<Equipment>(`/equipment/object/${kind}/${objectId}`)).data,
  });
  return q.data ? (
    <Button component={RouterLink} to={`/equipment/${q.data.id}`}>
      {q.data.type.name} · Vorlagendaten & Anschlüsse
    </Button>
  ) : null;
}
