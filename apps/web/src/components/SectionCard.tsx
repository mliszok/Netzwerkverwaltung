import type { ReactNode } from 'react';
import { Card, CardContent, Chip, List, Stack, Typography } from '@mui/material';

/**
 * Abschnittskarte einer Detailseite: Icon, Titel (h2), Zähler-Chip und Inhalt.
 * Bei `count === 0` wird nur `emptyText` gezeigt. Mit `list` werden die Kinder
 * in eine dichte MUI-`List` gesetzt (Zeilen als `ListItemButton`).
 */
export function SectionCard({
  icon,
  title,
  count,
  emptyText = 'Keine Einträge.',
  list = false,
  children,
}: {
  icon?: ReactNode;
  title: string;
  count: number;
  emptyText?: string;
  list?: boolean;
  children: ReactNode;
}) {
  return (
    <Card component="section" aria-label={title}>
      <CardContent>
        <Stack
          direction="row"
          spacing={1}
          sx={{
            alignItems: 'center',
            mb: count ? 1 : 0,
            '@media print': { breakAfter: 'avoid' },
          }}
        >
          {icon}
          <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>
            {title}
          </Typography>
          <Chip size="small" label={count} />
        </Stack>
        {count === 0 ? (
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
            {emptyText}
          </Typography>
        ) : list ? (
          <List dense disablePadding>
            {children}
          </List>
        ) : (
          children
        )}
      </CardContent>
    </Card>
  );
}
