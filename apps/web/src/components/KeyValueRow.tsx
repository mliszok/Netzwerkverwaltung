import type { ReactNode } from 'react';
import { Box, Typography } from '@mui/material';

/**
 * Eine Zeile „Bezeichner – Wert" in Detailkarten (Stammdaten, Schnellansicht).
 * Leere Werte (null/undefined/'') werden als `empty` (Standard „–") gezeigt;
 * `mono` für IP-/MAC-Adressen und Seriennummern.
 */
export function KeyValueRow({
  label,
  value,
  mono = false,
  empty = '–',
}: {
  label: string;
  value?: ReactNode | null;
  mono?: boolean;
  empty?: ReactNode;
}) {
  const isEmpty = value == null || value === '' || value === false;
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, py: 0.5 }}>
      <Typography
        variant="body2"
        sx={{
          color: 'text.secondary',
          flexShrink: 0,
        }}
      >
        {label}
      </Typography>
      <Typography
        variant="body2"
        component="div"
        sx={{ textAlign: 'right', fontFamily: mono ? 'monospace' : undefined, overflowWrap: 'anywhere' }}
      >
        {isEmpty ? empty : value}
      </Typography>
    </Box>
  );
}
