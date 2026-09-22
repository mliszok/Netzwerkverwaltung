import { memo, type MouseEvent } from 'react';
import { Box, ButtonBase, Tooltip, Typography } from '@mui/material';
import { contrastText, portStatusColor, portStatusLabel, statusColors } from '../../theme';
import { formatDateTime, vlanText } from '../../lib/format';
import type { Port } from '../../types';
import { isSfpPort, portAriaLabel, portShortLabel } from './portUtils';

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
}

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
}: PortCellProps) {
  const color = portStatusColor[port.status];
  const sfp = isSfpPort(port);
  const tooltip = (
    <Box sx={{ p: 0.5 }}>
      <Typography variant="subtitle2">{port.name}</Typography>
      <Typography
        variant="caption"
        sx={{
          display: 'block',
        }}
      >
        Status: {portStatusLabel[port.status]}
      </Typography>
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
        Datendose: {port.patchPanelPort?.outlet?.label ?? '–'}
      </Typography>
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
      {port.linkActive != null && (
        <Typography
          variant="caption"
          sx={{
            display: 'block',
          }}
        >
          Link: {port.linkActive ? 'aktiv (up)' : 'kein Link (down)'}
          {port.linkStatusAt ? ` · ${formatDateTime(port.linkStatusAt)}` : ''}
        </Typography>
      )}
    </Box>
  );

  return (
    <Tooltip title={tooltip} arrow enterDelay={400}>
      <ButtonBase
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
              boxShadow: `0 0 0 3px ${t.palette.background.paper}, 0 0 0 5px ${t.palette.primary.main}`,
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
              bgcolor: port.linkActive ? statusColors.link.up : statusColors.link.down,
              boxShadow: '0 0 0 1px rgba(0,0,0,0.45)',
            },
          }),
        })}
      >
        <span aria-hidden>{portShortLabel(port)}</span>
      </ButtonBase>
    </Tooltip>
  );
});
