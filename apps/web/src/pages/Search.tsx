import { useDeferredValue, useEffect, useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Box, Card, CardActionArea, CardContent, Chip, LinearProgress, Stack, Typography } from '@mui/material';
import { api } from '../api/client';
import { queryKeys } from '../api/queries';
import { PageHeader } from '../components/PageHeader';
import { TableSearch } from '../components/TableSearch';
import { EmptyState } from '../components/EmptyState';
import { QueryState } from '../components/QueryState';
import { labelSearchResultType, searchResultPath } from '../lib/search';
import type { SearchResult } from '../types';

/**
 * Volltextsuche als eigene Seite (Ziel von QR-Scan-Fremdinhalten und Deep-Links
 * `/search?q=…`). Der Suchbegriff steht in der URL; die Kopfzeilen-Suche im
 * Layout deckt den Alltag ab.
 */
export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const paramQ = params.get('q') ?? '';
  const [q, setQ] = useState(paramQ);
  const deferredQ = useDeferredValue(q.trim());

  // Externe Änderung der URL (z. B. QR-Scan → /search?q=…) übernehmen – während des
  // Renderns über den gemerkten vorherigen Wert (kein Effekt nötig).
  const [prevParamQ, setPrevParamQ] = useState(paramQ);
  if (paramQ !== prevParamQ) {
    setPrevParamQ(paramQ);
    setQ(paramQ);
  }

  // Suchbegriff in die URL spiegeln (teilbar, Zurück-Navigation), ohne History-Einträge.
  useEffect(() => {
    if (deferredQ === paramQ) return;
    setParams(
      (p) => {
        if (deferredQ) p.set('q', deferredQ);
        else p.delete('q');
        return p;
      },
      { replace: true },
    );
  }, [deferredQ, paramQ, setParams]);

  const query = useQuery({
    queryKey: queryKeys.search(deferredQ),
    queryFn: async () => (await api.get<SearchResult[]>('/search', { params: { q: deferredQ } })).data,
    enabled: deferredQ.length > 0,
  });

  return (
    <Box>
      <PageHeader
        title="Suche"
        subtitle="Netzwerkknoten, Ports, VLANs, Standorte (Gebäude, Etagen, Räume), Racks und Rack-Geräte, Datendosen, Patchfelder, Geräte, Subnetze, IP-Reservierungen, IP-/MAC-Adressen und Seriennummern"
      />
      <TableSearch
        value={q}
        onChange={setQ}
        // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Suchseite, das Suchfeld ist ihr einziger Zweck
        autoFocus
        label="Suchbegriff"
        placeholder="Netzwerkknoten, Port, VLAN, Raum, Rack, Datendose, Patchfeld, Subnetz, IP, MAC, Seriennummer …"
        sx={{ width: '100%', maxWidth: 720, mb: 2 }}
      />
      {query.isFetching && <LinearProgress sx={{ mb: 2, maxWidth: 720 }} aria-label="Suche läuft" />}
      {deferredQ.length === 0 ? (
        <Typography
          sx={{
            color: 'text.secondary',
          }}
        >
          Suchbegriff eingeben, um zu suchen.
        </Typography>
      ) : (
        <QueryState query={query} skeleton={null}>
          {(results) =>
            results.length === 0 ? (
              <EmptyState
                variant="filtered"
                title={`Keine Treffer für „${deferredQ}"`}
                description="Tipp: Teilbegriffe genügen – z. B. der Anfang eines Hostnamens oder einer IP."
              />
            ) : (
              <Stack
                spacing={1}
                component="ol"
                sx={{ listStyle: 'none', m: 0, p: 0, maxWidth: 720 }}
                aria-label="Suchergebnisse"
              >
                {results.map((r) => (
                  <Card key={`${r.type}-${r.id}`} component="li">
                    <CardActionArea component={RouterLink} to={searchResultPath(r)}>
                      <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 2, py: 1.5 }}>
                        <Chip
                          label={labelSearchResultType(r.type)}
                          size="small"
                          color="primary"
                          variant="outlined"
                          sx={{ flexShrink: 0 }}
                        />
                        <Box sx={{ minWidth: 0 }}>
                          <Typography variant="subtitle1" noWrap>
                            {r.title}
                          </Typography>
                          <Typography
                            variant="body2"
                            noWrap
                            sx={{
                              color: 'text.secondary',
                            }}
                          >
                            {r.subtitle}
                          </Typography>
                        </Box>
                      </CardContent>
                    </CardActionArea>
                  </Card>
                ))}
              </Stack>
            )
          }
        </QueryState>
      )}
    </Box>
  );
}
