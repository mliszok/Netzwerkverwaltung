import type { MouseEvent, ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Link, type LinkProps } from '@mui/material';

export interface EntityLinkProps extends Omit<LinkProps, 'href' | 'component' | 'onClick'> {
  /** Ziel-Route, z. B. `/rooms/12`. */
  to: string;
  children: ReactNode;
  /** Klick nicht an die (klickbare) Tabellenzeile weiterreichen (Standard true). */
  stopPropagation?: boolean;
  onClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
  /**
   * Schriftstärke, z. B. 600 für den Haupteintrag einer Tabellenzeile.
   *
   * Seit MUI 9 nimmt `Link` keine System-Kurzschreibweisen mehr entgegen; die
   * Angabe wird deshalb hier in `sx` übersetzt. Das hält die Aufrufstellen
   * unverändert kurz.
   */
  fontWeight?: number | string;
}

/**
 * Link auf ein Objekt (Raum, Rack, Switch …) für Tabellenzellen, Untertitel und
 * Listen. Verhindert, dass der Klick zusätzlich die Zeile auslöst, bleibt aber
 * ein echter Link (Tastatur, Mittelklick/„in neuem Tab öffnen").
 *
 *   <EntityLink to={`/rooms/${room.id}`}>{room.name}</EntityLink>
 *   <EntityLink to={`/racks/${r.id}`} fontWeight={600}>{r.name}</EntityLink>
 */
export function EntityLink({
  to,
  children,
  stopPropagation = true,
  onClick,
  sx,
  fontWeight,
  ...rest
}: EntityLinkProps) {
  return (
    <Link
      component={RouterLink}
      to={to}
      underline="hover"
      color="inherit"
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        if (stopPropagation) e.stopPropagation();
        onClick?.(e);
      }}
      sx={[
        { '&:hover': { color: 'primary.main' } },
        fontWeight !== undefined && { fontWeight },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
      {...rest}
    >
      {children}
    </Link>
  );
}
