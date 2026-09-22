import type { ReactNode } from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';
import InboxIcon from '@mui/icons-material/Inbox';
import FilterAltOffIcon from '@mui/icons-material/FilterAltOff';

export interface EmptyStateProps {
  /** Symbol (MUI-Icon, `fontSize="inherit"` empfohlen). */
  icon?: ReactNode;
  /** Überschrift; bei `variant="filtered"` Standard „Keine Treffer". */
  title?: string;
  description?: ReactNode;
  /** Primäraktion, z. B. <Button>Neu anlegen</Button>. */
  action?: ReactNode;
  /**
   * `filtered`: Es gibt Daten, aber der Filter blendet alles aus – zeigt
   * „Filter zurücksetzen" (wenn `onResetFilter` gesetzt) statt einer Anlege-Aktion.
   */
  variant?: 'default' | 'filtered';
  onResetFilter?: () => void;
  /** Weniger Innenabstand (in Tabellenzellen/Karten). */
  compact?: boolean;
}

/**
 * Einheitlicher Leerzustand für Listen, Abschnitte und Tabellen.
 *
 *   <EmptyState title="Noch keine Racks" description="…" action={<Button onClick={open}>Neues Rack</Button>} />
 *   <EmptyState variant="filtered" onResetFilter={() => setSiteId(null)} />
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  variant = 'default',
  onResetFilter,
  compact = false,
}: EmptyStateProps) {
  const filtered = variant === 'filtered';
  const heading = title ?? (filtered ? 'Keine Treffer für die aktuellen Filter' : 'Keine Einträge');
  const text = description ?? (filtered ? 'Passen Sie die Filter oder den Suchbegriff an.' : undefined);
  return (
    <Box
      role="status"
      sx={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        textAlign: 'center',
        py: compact ? 2 : 6,
        px: 2,
      }}
    >
      <Stack
        spacing={1}
        sx={{
          alignItems: 'center',
          maxWidth: 460,
        }}
      >
        <Box sx={{ fontSize: compact ? 32 : 48, color: 'text.disabled', display: 'flex' }} aria-hidden>
          {icon ?? (filtered ? <FilterAltOffIcon fontSize="inherit" /> : <InboxIcon fontSize="inherit" />)}
        </Box>
        <Typography variant={compact ? 'subtitle1' : 'h6'} sx={{ fontWeight: 600 }}>
          {heading}
        </Typography>
        {text && (
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
            {text}
          </Typography>
        )}
        {(action || (filtered && onResetFilter)) && (
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{
              flexWrap: 'wrap',
              justifyContent: 'center',
              pt: 1,
            }}
          >
            {filtered && onResetFilter && (
              <Button variant="outlined" startIcon={<FilterAltOffIcon />} onClick={onResetFilter}>
                Filter zurücksetzen
              </Button>
            )}
            {action}
          </Stack>
        )}
      </Stack>
    </Box>
  );
}
