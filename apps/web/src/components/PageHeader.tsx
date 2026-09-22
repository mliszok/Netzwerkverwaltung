import type { ReactNode } from 'react';
import { Box, Stack, Typography } from '@mui/material';
import { Breadcrumbs, type Crumb } from './Breadcrumbs';

export interface PageHeaderProps {
  title: ReactNode;
  /** Zweitzeile unter dem Titel (Text oder Elemente, z. B. EntityLinks). */
  subtitle?: ReactNode;
  /** Navigationspfad über dem Titel (Detailseiten). */
  breadcrumbs?: Crumb[];
  /** Symbol links vom Titel. */
  icon?: ReactNode;
  /** Chips/Badges rechts neben dem Titel (Status, Zähler …). */
  meta?: ReactNode;
  /** Filterzeile (Standort, Suche …) – unter dem Titel, links. */
  filters?: ReactNode;
  /** Aktionen – rechts; die Primäraktion (variant="contained") steht am Ende. */
  actions?: ReactNode;
  /** Kopf nicht drucken (Standard: Aktionen/Filter werden im Druck ausgeblendet). */
  hideOnPrint?: boolean;
}

/**
 * Einheitlicher Seitenkopf (ein Layout für Listen- und Detailseiten):
 *
 *   [Breadcrumbs]
 *   [Icon] Titel [meta]                          [actions …  Primäraktion]
 *   Untertitel
 *   [filters]
 *
 * Ein Breakpoint (`md`): darunter stehen Aktionen unter dem Titel und brechen um.
 */
export function PageHeader({
  title,
  subtitle,
  breadcrumbs,
  icon,
  meta,
  filters,
  actions,
  hideOnPrint = false,
}: PageHeaderProps) {
  return (
    <Box component="header" sx={{ mb: 2, displayPrint: hideOnPrint ? 'none' : undefined }}>
      {breadcrumbs && breadcrumbs.length > 0 && <Breadcrumbs items={breadcrumbs} />}
      <Box
        sx={{
          display: 'flex',
          flexDirection: { xs: 'column', md: 'row' },
          alignItems: { xs: 'stretch', md: 'flex-start' },
          justifyContent: 'space-between',
          columnGap: 2,
          rowGap: 1,
        }}
      >
        <Box sx={{ minWidth: 0, flex: '1 1 auto' }}>
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{
              alignItems: 'center',
              flexWrap: 'wrap',
            }}
          >
            {icon && (
              <Box sx={{ display: 'flex', color: 'primary.main' }} aria-hidden>
                {icon}
              </Box>
            )}
            <Typography variant="h5" component="h1" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
              {title}
            </Typography>
            {meta}
          </Stack>
          {subtitle && (
            <Typography
              variant="body2"
              component="div"
              sx={{
                color: 'text.secondary',
                mt: 0.25,
              }}
            >
              {subtitle}
            </Typography>
          )}
        </Box>
        {actions && (
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 1,
              flexShrink: 0,
              justifyContent: { xs: 'flex-start', md: 'flex-end' },
              displayPrint: 'none',
              '& .MuiButton-root': { flexShrink: 0 },
            }}
          >
            {actions}
          </Box>
        )}
      </Box>
      {filters && (
        <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, mt: 1.5, displayPrint: 'none' }}>
          {filters}
        </Box>
      )}
    </Box>
  );
}
