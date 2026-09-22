import { Box, Card, CardContent, Skeleton, Stack } from '@mui/material';

/**
 * Ladeskelett einer Seite: Titelzeile (+ optionale Filterzeile) und Kartenskelette.
 * Wird als Suspense-Fallback (App.tsx) und von QueryState während des Ladens
 * verwendet – so ersetzt kein nackter Ladebalken mehr den Seitenkopf.
 *
 * Props:
 * - `cards`   Anzahl der Kartenskelette (Standard 1)
 * - `rows`    Zeilen je Karte (Standard 6)
 * - `filters` Filterzeile unter dem Titel andeuten
 * - `columns` Karten nebeneinander (Grid) statt untereinander
 */
export function PageSkeleton({
  cards = 1,
  rows = 6,
  filters = false,
  columns = false,
  breadcrumbs = false,
}: {
  cards?: number;
  rows?: number;
  filters?: boolean;
  columns?: boolean;
  breadcrumbs?: boolean;
}) {
  return (
    <Box aria-busy="true" aria-label="Wird geladen" role="status">
      {breadcrumbs && <Skeleton variant="text" width={220} height={20} sx={{ mb: 0.5 }} />}
      <Stack
        direction="row"
        spacing={2}
        sx={{
          alignItems: 'center',
          mb: filters ? 1 : 2,
        }}
      >
        <Skeleton variant="text" width={220} height={40} />
        <Box sx={{ flex: 1 }} />
        <Skeleton variant="rounded" width={140} height={36} sx={{ display: { xs: 'none', sm: 'block' } }} />
      </Stack>
      {filters && (
        <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
          <Skeleton variant="rounded" width={220} height={40} />
          <Skeleton variant="rounded" width={180} height={40} sx={{ display: { xs: 'none', sm: 'block' } }} />
        </Stack>
      )}
      <Box
        sx={
          columns
            ? { display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: `repeat(${Math.min(cards, 2)}, 1fr)` } }
            : { display: 'flex', flexDirection: 'column', gap: 2 }
        }
      >
        {Array.from({ length: cards }, (_, i) => (
          <Card key={i}>
            <CardContent>
              {Array.from({ length: rows }, (_, r) => (
                <Skeleton key={r} variant="text" height={28} width={`${100 - ((r * 17) % 35)}%`} />
              ))}
            </CardContent>
          </Card>
        ))}
      </Box>
    </Box>
  );
}
