/* eslint-disable react-refresh/only-export-components -- Formular-/Hilfsfunktionen gehören fachlich zur Komponente; Fast Refresh lädt diese Datei dann vollständig neu. */
import { Link as RouterLink } from 'react-router-dom';
import { Breadcrumbs as MuiBreadcrumbs, Link, Typography } from '@mui/material';
import NavigateNextIcon from '@mui/icons-material/NavigateNext';
import type { Rack, Room } from '../types';

export interface Crumb {
  label: string;
  /** Route; der letzte Eintrag (aktuelle Seite) hat üblicherweise kein `to`. */
  to?: string;
}

/**
 * Navigationspfad für Detailseiten (Standorte › Raum › Rack › Objekt).
 * Einträge mit `to` sind RouterLinks, der letzte Eintrag wird als aktuelle Seite markiert.
 */
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  if (items.length === 0) return null;
  return (
    <MuiBreadcrumbs
      aria-label="Navigationspfad"
      separator={<NavigateNextIcon fontSize="small" />}
      maxItems={4}
      itemsBeforeCollapse={1}
      itemsAfterCollapse={2}
      sx={{ mb: 0.5, displayPrint: 'none', '& .MuiBreadcrumbs-ol': { rowGap: 0.25 } }}
    >
      {items.map((c, i) => {
        const last = i === items.length - 1;
        if (!c.to || last) {
          return (
            <Typography
              key={i}
              variant="body2"
              color={last ? 'text.primary' : 'text.secondary'}
              aria-current={last ? 'page' : undefined}
              noWrap
              sx={{ maxWidth: 260 }}
            >
              {c.label}
            </Typography>
          );
        }
        return (
          <Link key={i} component={RouterLink} to={c.to} variant="body2" color="inherit" noWrap sx={{ maxWidth: 260 }}>
            {c.label}
          </Link>
        );
      })}
    </MuiBreadcrumbs>
  );
}

/** Pfadanfang „Standorte › Raum" für Objekte mit Raum (Raum optional). */
export function roomCrumbs(room?: Room | null): Crumb[] {
  const crumbs: Crumb[] = [{ label: 'Standorte', to: '/sites' }];
  if (room?.floor?.building?.site) crumbs.push({ label: room.floor.building.site.name, to: '/sites?site=' + room.floor.building.site.id });
  if (room?.floor?.building) crumbs.push({ label: room.floor.building.name, to: '/sites?building=' + room.floor.building.id });
  if (room?.floor) crumbs.push({ label: room.floor.name, to: '/sites?floor=' + room.floor.id });
  if (room) crumbs.push({ label: room.name, to: `/rooms/${room.id}` });
  return crumbs;
}

/** Pfadanfang „Standorte › Raum › Rack" für Einbauten (Rack optional). */
export function rackCrumbs(rack?: Rack | null): Crumb[] {
  const crumbs = roomCrumbs(rack?.room);
  if (rack) crumbs.push({ label: rack.name, to: `/racks/${rack.id}` });
  return crumbs;
}
