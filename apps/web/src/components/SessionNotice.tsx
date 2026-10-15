import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button } from '@mui/material';
import { Link } from 'react-router-dom';
import { api } from '../api/client';

export function SessionNotice() {
  const query = useQuery({
    queryKey: ['account-security', 'current'],
    queryFn: async () => ({
      ...(await api.get<{ absoluteExpiresAt: string }>('/auth/security/current')).data,
      checkedAt: Date.now(),
    }),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const { refetch } = query;
  useEffect(() => {
    const check = () => {
      void refetch();
    };
    window.addEventListener('nv-session-check', check);
    return () => window.removeEventListener('nv-session-check', check);
  }, [refetch]);
  const minutes = query.data
    ? Math.ceil((new Date(query.data.absoluteExpiresAt).getTime() - query.data.checkedAt) / 60_000)
    : Infinity;
  if (minutes > 15) return null;
  return (
    <Alert
      severity="warning"
      sx={{ mb: 2 }}
      action={
        <Button component={Link} to="/settings?tab=account" color="inherit">
          Mein Konto
        </Button>
      }
    >
      Die maximale Sitzungsdauer endet in etwa {Math.max(0, minutes)} Minuten. Bitte speichern Sie Ihre Arbeit und
      melden Sie sich anschließend erneut an.
    </Alert>
  );
}
