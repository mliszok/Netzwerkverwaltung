import { memo, useEffect, useRef, type MouseEvent } from 'react';
import { Box, ButtonBase, Tooltip, Typography, useTheme } from '@mui/material';
import { contrastText, statusColors } from '../../theme';
import { connectionColors, connectionLabels, connectionSymbols, observedLink, portConnection, useObservationTime } from '../../lib/connectionStatus';
import { formatDateTime, vlanText } from '../../lib/format';
import type { Port } from '../../types';
import { isSfpPort, portAriaLabel, portShortLabel } from './portUtils';
import { SharedOutletCount } from '../outlet/OutletOccupancy';
import { outletAtSwitchPort } from '../../lib/outletOccupancy';

export interface PortCellProps {
  port: Port;
  /** Klick (mit Modifier-Tasten: Shift = Bereich, Strg/Cmd = einzeln zur Auswahl). */
  onClick: (port: Port, event: MouseEvent<HTMLButtonElement>) => void;
  /** Teil der Mehrfachauswahl. */
  selected?: boolean;
  /** Aktuell im Port-Drawer geöffnet. */
  active?: boolean;
  /** Mehrfachauswahl aktiv → Kachel ist ein Umschalter (aria-pressed). */
  multiMode?: boolean;
  /**
   * Beim Öffnen per Link (`?port=` aus QR-Etikett/Suche) die Kachel ins
   * Sichtfeld scrollen und einmal kurz hervorheben. Wird nur gesetzt, wenn der
   * Parameter von außen kam – nicht bei Klicks auf der Seite.
   */
  reveal?: boolean;
}

/** Dauer der Hervorhebung nach dem Sprung zur Kachel. */
const REVEAL_MS = 1500;

/**
 * Port-Kachel im Switch-Raster: echte Schaltfläche (Tastatur, Fokusring,
 * `aria-label` mit Status/VLAN). Farben aus dem Theme (portStatusColor,
 * statusColors.sfp/link, surfaces.portBorder).
 */
export const PortCell = memo(function PortCell({
  port,
  onClick,
  selected = false,
  active = false,
  multiMode = false,
  reveal = false,
}: PortCellProps) {
  const theme = useTheme();
  const connection = portConnection(port);
  const color = connectionColors[connection.state];
  const now = useObservationTime();
  const link = observedLink(port, now);
  const sfp = isSfpPort(port);
  const outlet = outletAtSwitchPort(port);
  const ref = useRef<HTMLButtonElement>(null);
  const paper = theme.palette.background.paper;
  const primary = theme.palette.primary.main;
  // Ring des im Drawer geöffneten Ports – auch Endzustand der Hervorhebung,
  // damit sie ohne Sprung in den Ruhezustand übergeht.
  const activeRing = `0 0 0 3px ${paper}, 0 0 0 5px ${primary}`;

  // Sprung zur Kachel: horizontal innerhalb des Rasters, vertikal auf der Seite.
  // Ein Frame warten, damit das Raster nach dem ersten Rendern fertig gelegt ist.
  // Die Hervorhebung läuft über die Web-Animations-API statt über State – so
  // löst sie kein erneutes Rendern des memoisierten Rasters aus.
  useEffect(() => {
    if (!reveal) return;
    const el = ref.current;
    if (!el) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const wideRing = `0 0 0 3px ${paper}, 0 0 0 8px ${primary}`;
    let animation: Animation | undefined;
    const frame = requestAnimationFrame(() => {
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
      if (typeof el.animate === 'function') {
        // Kein Bewegen, nur Ein-/Ausblenden des Rings – daher auch bei reduzierter Bewegung vertretbar.
        animation = el.animate(
          [
            { boxShadow: wideRing, offset: 0 },
            { boxShadow: wideRing, offset: 0.7 },
            { boxShadow: active ? activeRing : 'none', offset: 1 },
          ],
          { duration: REVEAL_MS, easing: 'ease-out' },
        );
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      animation?.cancel();
    };
  }, [reveal, active, activeRing, paper, primary]);
  const tooltip = (
    <Box sx={{ p: 0.5 }}>
      <Typography variant="subtitle2">{port.name}</Typography>
      <Typography
        variant="caption"
        sx={{
          display: 'block',
        }}
      >
        Dokumentation: {connectionLabels[connection.state]}
      </Typography>
      <Typography variant="caption" sx={{ display: 'block' }}>{connection.reason}</Typography>
      <Typography
        variant="caption"
        sx={{
          display: 'block',
        }}
      >
        Anschluss: {sfp ? 'SFP (Glasfaser/DAC)' : 'Kupfer (RJ45)'}
      </Typography>
      <Typography
        variant="caption"
        sx={{
          display: 'block',
        }}
      >
        VLAN: {vlanText(port) || '–'}
      </Typography>
      <Typography
        variant="caption"
        sx={{
          display: 'block',
        }}
      >
        Beschreibung: {port.description || '–'}
      </Typography>
      <Typography
        variant="caption"
        sx={{
          display: 'block',
        }}
      >
        Patchfeld:{' '}
        {port.patchPanelPort ? `${port.patchPanelPort.patchPanel?.name ?? ''}:${port.patchPanelPort.number}` : '–'}
      </Typography>
      <Typography
        variant="caption"
        sx={{
          display: 'block',
        }}
      >
        Datendose: {outlet?.label ?? '–'}
      </Typography>
      {(outlet?.devices?.length ?? 0) > 1 && <Typography variant="caption" sx={{ display: 'block' }}>
        {outlet!.devices!.length} Geräte · geteilt: {outlet!.devices!.map((device) => device.name).join(', ')}
      </Typography>}
      {port.device && (
        <Typography
          variant="caption"
          sx={{
            display: 'block',
          }}
        >
          Endgerät (direkt): {port.device.name}
        </Typography>
      )}
      {(
        <Typography
          variant="caption"
          sx={{
            display: 'block',
          }}
        >
          SNMP: {link.label}
          {port.linkStatusAt ? ` · ${formatDateTime(port.linkStatusAt)}` : ''}
        </Typography>
      )}
    </Box>
  );

  return (
    <Tooltip title={tooltip} arrow enterDelay={400}>
      <ButtonBase
        ref={ref}
        focusRipple
        onClick={(e) => onClick(port, e)}
        aria-label={portAriaLabel(port, { selected, active })}
        aria-pressed={multiMode ? selected : undefined}
        aria-current={active ? 'true' : undefined}
        sx={(t) => ({
          position: 'relative',
          width: 38,
          height: 38,
          borderRadius: 1,
          bgcolor: color,
          color: contrastText(color),
          // Touch-Geräte (Tablet): größere Kacheln für treffsichere Taps (Apple-Richtwert 44px).
          '@media (pointer: coarse)': { width: 44, height: 44 },
          fontSize: 12,
          fontWeight: 600,
          fontFamily: 'inherit',
          // SFP-Ports: amberfarbener, gestrichelter Rahmen statt des dezenten Standardrahmens.
          border: sfp ? `2px dashed ${statusColors.sfp}` : `2px solid ${t.palette.surfaces.portBorder}`,
          transition: 'transform .1s, box-shadow .1s',
          '&:hover': { transform: 'scale(1.12)', boxShadow: 3, zIndex: 1 },
          '&:focus-visible': {
            outline: '3px solid',
            outlineColor: t.palette.primary.main,
            outlineOffset: 2,
            zIndex: 1,
          },
          // Mehrfachauswahl: heller Ring um ausgewählte Ports.
          ...(selected && { outline: `3px solid ${t.palette.info.light}`, outlineOffset: 1 }),
          // Im Drawer geöffneter Port: Ring in Primärfarbe.
          ...(active &&
            !selected && {
              boxShadow: activeRing,
              zIndex: 1,
            }),
          // Kleiner Eck-Punkt als zusätzlicher SFP-Indikator.
          ...(sfp && {
            '&::after': {
              content: '""',
              position: 'absolute',
              top: 2,
              right: 2,
              width: 6,
              height: 6,
              borderRadius: '50%',
              bgcolor: statusColors.sfp,
              boxShadow: '0 0 0 1px rgba(0,0,0,0.35)',
            },
          }),
          // Link-Status aus SNMP (unten links): grün = aktiv, rot = kein Link.
          ...(port.linkActive != null && {
            '&::before': {
              content: '""',
              position: 'absolute',
              bottom: 2,
              left: 2,
              width: 6,
              height: 6,
              borderRadius: '50%',
              bgcolor: link.color,
              boxShadow: '0 0 0 1px rgba(0,0,0,0.45)',
            },
          }),
        })}
      >
        <span aria-hidden>{portShortLabel(port)}</span>
        <Box component="span" aria-hidden sx={{ position: 'absolute', right: 2, bottom: 0, fontSize: 10, lineHeight: 1.2 }}>{connectionSymbols[connection.state]}</Box>
        <SharedOutletCount outlet={outlet} />
      </ButtonBase>
    </Tooltip>
  );
});
