import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Box, Card, CardActionArea, CardContent, Chip, LinearProgress, Stack, TextField, Typography,
} from '@mui/material';
import { api } from '../api/client';
import { searchResultPath, searchResultTypeLabel } from '../lib/search';
import type { SearchResult } from '../types';

export function SearchPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const paramQ = params.get('q') ?? '';
  const [q, setQ] = useState(paramQ);
  const [debouncedQ, setDebouncedQ] = useState(paramQ);

  useEffect(() => {
    setQ(paramQ);
    setDebouncedQ(paramQ);
  }, [paramQ]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(q.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [q]);

  const { data, isFetching } = useQuery({
    queryKey: ['search', debouncedQ],
    queryFn: async () => (await api.get<SearchResult[]>('/search', { params: { q: debouncedQ } })).data,
    enabled: debouncedQ.length > 0,
  });

  return (
    <Box>
      <Typography variant="h5" sx={{ mb: 2 }}>Suche</Typography>
      <TextField
        fullWidth
        autoFocus
        placeholder="Switch, Port, VLAN, Raum, Dose, Patchfeld, IP, MAC, Seriennummer ..."
        value={q}
        onChange={(e) => setQ(e.target.value)}
        sx={{ mb: 2 }}
      />
      {isFetching && <LinearProgress sx={{ mb: 2 }} />}
      <Stack spacing={1}>
        {data?.map((r) => (
          <Card key={`${r.type}-${r.id}`}>
            <CardActionArea onClick={() => navigate(searchResultPath(r))}>
              <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 2, py: 1.5 }}>
                <Chip label={searchResultTypeLabel[r.type]} size="small" color="primary" variant="outlined" />
                <Box>
                  <Typography variant="subtitle1">{r.title}</Typography>
                  <Typography variant="body2" color="text.secondary">{r.subtitle}</Typography>
                </Box>
              </CardContent>
            </CardActionArea>
          </Card>
        ))}
        {data?.length === 0 && debouncedQ && !isFetching && (
          <Typography color="text.secondary">Keine Treffer.</Typography>
        )}
      </Stack>
    </Box>
  );
}
