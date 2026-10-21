import { useState, type ReactNode } from 'react';
import {
  Badge,
  Box,
  Button,
  Chip,
  Collapse,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Stack,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
  type ButtonProps,
} from '@mui/material';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import FilterListIcon from '@mui/icons-material/FilterList';
import PrintIcon from '@mui/icons-material/Print';
import { Breadcrumbs, type Crumb } from './Breadcrumbs';
import { Link as RouterLink, useLocation } from 'react-router-dom';
import { ExportDialog, type ExportContext } from './ExportDialog';
import { ActionMenu } from './ActionMenu';

/**
 * Eine Aktion im Seitenkopf. Auf breiten Bildschirmen wird jede als Knopf
 * gezeigt; auf schmalen bleiben nur `primary` und `keepVisible` sichtbar, der
 * Rest wandert in ein ⋮-Menü. So beginnt der Inhalt auf dem Smartphone im
 * ersten Bildschirm statt hinter vier Reihen Knöpfen.
 */
export interface HeaderAction {
  key: string;
  label: string;
  icon?: ReactNode;
  onClick?: () => void;
  to?: string;
  /** Hauptaktion: `contained`, steht rechts außen, bleibt überall sichtbar. */
  primary?: boolean;
  /** Auch auf schmalen Bildschirmen als Knopf zeigen (z. B. eine laufende Sammelaktion). */
  keepVisible?: boolean;
  disabled?: boolean;
  color?: ButtonProps['color'];
  variant?: ButtonProps['variant'];
  /** Für Symbol-Knöpfe ohne sichtbaren Text; sonst reicht `label`. */
  ariaLabel?: string;
  /** Erklärt einen deaktivierten Knopf (wird als Tooltip gezeigt). */
  disabledReason?: string;
  dividerBefore?: boolean;
}

/** Ein gesetzter Filter, als abwählbarer Chip unter der Filterzeile. */
export interface ActiveFilter {
  key: string;
  label: string;
  onClear: () => void;
}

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
  /**
   * Suchfeld – bleibt auf jeder Breite sichtbar. Getrennt von `filters`, weil
   * Suchen die häufigste Handlung auf einer Liste ist.
   */
  search?: ReactNode;
  /** Weitere Filter (Standort, Status, Ansicht …). Auf schmalen Bildschirmen hinter „Filter“. */
  filters?: ReactNode;
  /** Gesetzte Filter für den Zähler am Filter-Knopf und die Chips auf schmalen Bildschirmen. */
  activeFilters?: ActiveFilter[];
  /** Strukturierte Aktionen – bevorzugt; erlauben das ⋮-Menü auf schmalen Bildschirmen. */
  actionItems?: HeaderAction[];
  /** Optional gebündelte Aktionen; alle übrigen Aktionen behalten ihr Verhalten. */
  actionGroups?: { label: string; keys: string[] }[];
  exportContext?: ExportContext;
  /**
   * Freie Aktionen (Menüs, Umschalter …) – werden immer gezeigt. Nur für das,
   * was sich nicht als HeaderAction ausdrücken lässt.
   */
  actions?: ReactNode;
  /** Kopf nicht drucken (Standard: Aktionen/Filter werden im Druck ausgeblendet). */
  hideOnPrint?: boolean;
}

/**
 * Einheitlicher Seitenkopf (ein Layout für Listen- und Detailseiten):
 *
 *   [Breadcrumbs]
 *   [Icon] Titel [meta]                    [actionItems …  Primäraktion] [actions]
 *   Untertitel
 *   [search] [filters]                                     (breit)
 *   [search] [Filter (n)]  → Chips → einklappbare filters  (schmal)
 */
export function PageHeader({
  title,
  subtitle,
  breadcrumbs,
  icon,
  meta,
  search,
  filters,
  activeFilters = [],
  actionItems = [],
  actionGroups = [],
  exportContext,
  actions,
  hideOnPrint = false,
}: PageHeaderProps) {
  const theme = useTheme();
  const narrow = useMediaQuery(theme.breakpoints.down('md'));
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const location = useLocation();
  const objectMatch = /^\/(devices|outlets|racks|switches|patchpanels)(?:\/(\d+))?$/.exec(location.pathname);
  const exportOptions = exportContext ?? (objectMatch ? { kind: objectMatch[1], objectId: objectMatch[2] ? Number(objectMatch[2]) : undefined } : undefined);
  if (exportOptions) actionItems = [...actionItems, { key: 'inventory-export', label: 'Inventardaten exportieren …', onClick: () => setExportOpen(true) }];
  if ((exportOptions || ['/', '/sites', '/equipment', '/patchplans', '/vlans'].includes(location.pathname)) && !actionItems.some(action => action.key === 'print')) {
    actionItems = [...actionItems, { key: 'print', label: 'Ansicht drucken', icon: <PrintIcon />, onClick: () => window.print() }];
  }

  const groupedKeys = new Set(actionGroups.flatMap(group => group.keys));
  const standalone = actionItems.filter(action => !groupedKeys.has(action.key));
  const visible = narrow ? standalone.filter((a) => a.primary || a.keepVisible) : standalone;
  const inMenu = narrow ? standalone.filter((a) => !a.primary && !a.keepVisible) : [];
  // Hauptaktion immer rechts außen, unabhängig von der Reihenfolge im Array.
  const ordered = [...visible.filter((a) => !a.primary), ...visible.filter((a) => a.primary)];
  const hasFilters = Boolean(filters);
  const filterCount = activeFilters.length;

  const renderButton = (a: HeaderAction) => {
    const button = (
      <Button
        key={a.key}
        variant={a.variant ?? (a.primary ? 'contained' : 'outlined')}
        color={a.color}
        startIcon={a.icon}
        onClick={a.onClick}
        {...(a.to ? { component: RouterLink, to: a.to } : {})}
        disabled={a.disabled}
        aria-label={a.ariaLabel}
        sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}
      >
        {a.label}
      </Button>
    );
    // Ein deaktivierter Knopf feuert keine Maus-Ereignisse; der Tooltip braucht
    // deshalb eine umschließende Box.
    return a.disabled && a.disabledReason ? (
      <Tooltip key={a.key} title={a.disabledReason}>
        <Box component="span" sx={{ display: 'inline-flex' }}>
          {button}
        </Box>
      </Tooltip>
    ) : (
      button
    );
  };

  return (
    <Box component="header" sx={{ mb: 2, displayPrint: hideOnPrint ? 'none' : undefined }}>
      {exportOpen && exportOptions && <ExportDialog context={exportOptions} onClose={() => setExportOpen(false)} />}
      {breadcrumbs && breadcrumbs.length > 0 && <Breadcrumbs items={breadcrumbs} />}
      <Typography variant="caption" sx={{ display: 'none', displayPrint: 'block', mb: 1 }}>
        Ausdruck der aktuellen Ansicht{activeFilters.length ? ' · ' + activeFilters.map(filter => filter.label).join(' · ') : ''}. Eingeklappte Gruppen und ausgeblendete Spalten bleiben ausgeblendet.
      </Typography>
      <Box
        sx={{
          display: 'flex',
          flexDirection: { xs: 'column', md: 'row' },
          flexWrap: 'wrap',
          alignItems: { xs: 'stretch', md: 'flex-start' },
          justifyContent: 'space-between',
          columnGap: 2,
          rowGap: 1,
        }}
      >
        <Box sx={{ minWidth: 0, maxWidth: '100%', flex: { xs: '1 1 auto', md: '1 1 260px' } }}>
          <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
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
            <Typography variant="body2" component="div" sx={{ color: 'text.secondary', mt: 0.25 }}>
              {subtitle}
            </Typography>
          )}
        </Box>
        {(ordered.length > 0 || inMenu.length > 0 || actionGroups.length > 0 || actions) && (
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 1,
              flexShrink: 1,
              maxWidth: '100%',
              ml: { md: 'auto' },
              justifyContent: { xs: 'flex-start', md: 'flex-end' },
              displayPrint: 'none',
              '& .MuiButton-root': { flexShrink: 0 },
            }}
          >
            {actions}
            {actionGroups.map(group => <ActionMenu key={group.label} label={group.label}
              items={group.keys.flatMap(key => actionItems.filter(action => action.key === key))} />)}
            {ordered.map(renderButton)}
            {inMenu.length > 0 && (
              <>
                <IconButton
                  aria-label="Weitere Aktionen"
                  aria-haspopup="menu"
                  aria-expanded={menuAnchor ? 'true' : undefined}
                  onClick={(e) => setMenuAnchor(e.currentTarget)}
                  sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}
                >
                  <MoreVertIcon />
                </IconButton>
                <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)}>
                  {inMenu.map((a) => (
                    <MenuItem
                      key={a.key}
                      disabled={a.disabled}
                      {...(a.to ? { component: RouterLink, to: a.to } : {})}
                      onClick={() => {
                        setMenuAnchor(null);
                        a.onClick?.();
                      }}
                    >
                      {a.icon && <ListItemIcon>{a.icon}</ListItemIcon>}
                      <ListItemText primary={a.label} secondary={a.disabled ? a.disabledReason : undefined} />
                    </MenuItem>
                  ))}
                </Menu>
              </>
            )}
          </Box>
        )}
      </Box>

      {(search || hasFilters) && (
        <Box sx={{ mt: 1.5, displayPrint: 'none' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
            {search}
            {hasFilters && !narrow && filters}
            {hasFilters && narrow && (
              <Badge badgeContent={filterCount} color="primary" overlap="rectangular">
                <Button
                  variant="outlined"
                  startIcon={<FilterListIcon />}
                  onClick={() => setFiltersOpen((o) => !o)}
                  aria-expanded={filtersOpen}
                  aria-controls="page-header-filters"
                >
                  Filter
                </Button>
              </Badge>
            )}
          </Box>
          {hasFilters && narrow && (
            <>
              {filterCount > 0 && (
                <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: 'wrap', mt: 1 }}>
                  {activeFilters.map((f) => (
                    <Chip key={f.key} size="small" label={f.label} onDelete={f.onClear} />
                  ))}
                </Stack>
              )}
              <Collapse in={filtersOpen} id="page-header-filters">
                <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, mt: 1 }}>{filters}</Box>
              </Collapse>
            </>
          )}
        </Box>
      )}
    </Box>
  );
}
