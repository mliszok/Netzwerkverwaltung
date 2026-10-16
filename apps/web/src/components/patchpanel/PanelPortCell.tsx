/* eslint-disable react-refresh/only-export-components -- Formular-/Hilfsfunktionen gehören fachlich zur Komponente; Fast Refresh lädt diese Datei dann vollständig neu. */
import { Box, ButtonBase, Stack, Tooltip, Typography } from '@mui/material';
import { contrastText, statusColors } from '../../theme';
import type { PatchPanelPort } from '../../types';
import { SharedOutletCount } from '../outlet/OutletOccupancy';
import { outletAtPanelPort } from '../../lib/outletOccupancy';
import { connectionColors, connectionLabels, connectionSymbols } from '../../lib/connectionStatus';

/** Standard-Markierungsfarbe für Fremdnutzung ohne eigene Farbe. */
export const FOREIGN_DEFAULT_COLOR = '#d32f2f';

/** Graue Schraffur über der Fremdfarbe (Fremdnutzung). */
export const FOREIGN_STRIPES = 'repeating-linear-gradient(45deg, rgba(110,110,110,0.65) 0 4px, transparent 4px 8px)';

/**
 * Belegungsfarbe eines Patchfeld-Ports: vordere Seite = Switch-Port, hintere
 * Seite = Datendose ODER Strecke zu einem anderen Patchfeld. Farben zentral aus
 * `statusColors.patchPort` (Logik und Legende teilen sich dieselben Werte).
 */
export function panelPortColor(p: PatchPanelPort): string {
  if (p.connectionStatus) return connectionColors[p.connectionStatus.state];
  const front = !!p.switchPort;
  const back = !!p.outlet || !!p.linkedPanelPort;
  if (front && back) return statusColors.patchPort.connected;
  if (front || back) return statusColors.patchPort.half;
  return statusColors.patchPort.free;
}

/** Kurzbeschreibung der Belegung (für Tooltip, aria-label und Tabellen). */
export function panelPortSummary(p: PatchPanelPort): string {
  const parts: string[] = [];
  const peer = p.linkedPanelPort ?? p.linkedFromPanelPort;
  const source = p.switchPort ?? peer?.switchPort;
  if (p.connectionStatus) parts.push(connectionLabels[p.connectionStatus.state], p.connectionStatus.reason);
  if (p.foreignUse) parts.push('Fremdnutzung');
  parts.push(
    source
      ? `Switch-Port ${source.switch?.hostname ?? ''} ${source.name}`.trim()
      : 'kein Switch-Port',
  );
  if (peer) {
    parts.push(`Strecke zu ${peer.patchPanel?.name ?? 'Patchfeld'} Port ${peer.number}`);
  }
  const outlet = outletAtPanelPort(p);
  parts.push(outlet ? `Datendose ${outlet.label}` : 'keine Datendose');
  const shared = outlet?.devices?.length ?? 0;
  if (shared > 1) parts.push(`${shared} Geräte, geteilte Datendose`);
  if (p.note) parts.push(`Notiz: ${p.note}`);
  return parts.join(', ');
}

/**
 * Port-Kachel im Patchfeld-Raster – eine echte Schaltfläche (Tastatur, Fokusring,
 * `aria-label` mit Belegung), damit die Informationen nicht nur im Hover-Tooltip
 * stehen. Glasfaser-Ports rund (LC-Kupplung), Kupfer-Ports eckig (RJ45).
 */
export function PanelPortCell({
  port,
  fiber,
  selected = false,
  onClick,
}: {
  port: PatchPanelPort;
  fiber: boolean;
  selected?: boolean;
  onClick: () => void;
}) {
  const foreign = !!port.foreignUse;
  const foreignColor = port.color || FOREIGN_DEFAULT_COLOR;
  const bg = foreign ? foreignColor : panelPortColor(port);
  const outlet = outletAtPanelPort(port);
  const peer = port.linkedPanelPort ?? port.linkedFromPanelPort;
  const source = port.switchPort ?? peer?.switchPort;
  const tooltip = (
    <Box sx={{ p: 0.5 }}>
      <Typography variant="subtitle2">Port {port.number}</Typography>
      {port.connectionStatus && <Typography variant="caption" sx={{ display: 'block' }}>{port.connectionStatus.reason}</Typography>}
      {foreign && (
        <Typography
          variant="caption"
          sx={{
            display: 'block',
          }}
        >
          Fremdnutzung
        </Typography>
      )}
      <Typography
        variant="caption"
        sx={{
          display: 'block',
        }}
      >
        Switch-Port: {source ? `${source.switch?.hostname ?? ''} ${source.name}` : '–'}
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
      {peer && (
        <Typography
          variant="caption"
          sx={{
            display: 'block',
          }}
        >
          Strecke: {peer.patchPanel?.name ?? '?'} · Port {peer.number}
        </Typography>
      )}
      {port.note && (
        <Typography
          variant="caption"
          sx={{
            display: 'block',
          }}
        >
          Notiz: {port.note}
        </Typography>
      )}
    </Box>
  );
  return (
    <Tooltip title={tooltip} arrow>
      <ButtonBase
        onClick={onClick}
        aria-label={`Port ${port.number}: ${panelPortSummary(port)}`}
        aria-pressed={selected}
        focusRipple
        sx={(t) => ({
          position: 'relative',
          width: 38,
          height: 38,
          borderRadius: fiber ? '50%' : 1,
          // Touch-Geräte (Tablet): größere Kacheln für treffsichere Taps (Richtwert 44 px).
          '@media (pointer: coarse)': { width: 44, height: 44 },
          bgcolor: bg,
          color: contrastText(bg),
          backgroundImage: foreign ? FOREIGN_STRIPES : undefined,
          fontSize: 12,
          fontWeight: 600,
          // Markierungsfarbe als auffälliger Ring; sonst dezenter Standard-Rand.
          border: foreign
            ? `2px solid ${foreignColor}`
            : port.color
              ? `3px solid ${port.color}`
              : `2px solid ${t.palette.surfaces.portBorder}`,
          transition: 'transform .1s',
          '&:hover': { transform: 'scale(1.12)', boxShadow: 3 },
          '&:focus-visible': { outline: `3px solid ${t.palette.primary.main}`, outlineOffset: 2 },
          ...(selected && { boxShadow: `0 0 0 3px ${t.palette.primary.main}` }),
        })}
      >
        {port.number}
        {port.connectionStatus && <Box component="span" aria-hidden sx={{ position: 'absolute', right: 2, bottom: 0, fontSize: 10 }}>{connectionSymbols[port.connectionStatus.state]}</Box>}
        <SharedOutletCount outlet={outlet} />
        {/* Notiz-Indikator (ohne dass die Belegungsfarbe verloren geht). */}
        {port.note && (
          <Box aria-hidden sx={{ position: 'absolute', top: 1, right: 3, fontSize: 9, lineHeight: 1 }}>
            •
          </Box>
        )}
      </ButtonBase>
    </Tooltip>
  );
}

function LegendChip({
  color,
  label,
  stripes = false,
  ring = false,
}: {
  color: string;
  label: string;
  stripes?: boolean;
  ring?: boolean;
}) {
  return (
    <Box component="li" sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      <Box
        aria-hidden
        sx={{
          width: 14,
          height: 14,
          borderRadius: 0.5,
          bgcolor: ring ? 'transparent' : color,
          border: ring ? `3px solid ${color}` : undefined,
          backgroundImage: stripes
            ? 'repeating-linear-gradient(45deg, rgba(110,110,110,0.65) 0 3px, transparent 3px 6px)'
            : undefined,
        }}
      />
      <Typography
        variant="caption"
        sx={{
          color: 'text.secondary',
        }}
      >
        {label}
      </Typography>
    </Box>
  );
}

/** Legende zum Port-Raster – nutzt dieselben Farben wie `panelPortColor`. */
export function PanelPortLegend() {
  return (
    <Stack
      component="ul"
      direction="row"
      spacing={1.5}
      aria-label="Legende"
      sx={{ mt: 2, flexWrap: 'wrap', rowGap: 1, listStyle: 'none', m: 0, p: 0, pt: 2 }}
    >
      {(['CONNECTED', 'PATCHED', 'INCOMPLETE', 'ERROR', 'FREE', 'UPLINK'] as const).map(state => <LegendChip key={state} color={connectionColors[state]} label={`${connectionSymbols[state]} ${connectionLabels[state]}`} />)}
      <LegendChip color={FOREIGN_DEFAULT_COLOR} label="farbiger Ring = Markierung" ring />
      <LegendChip color={FOREIGN_DEFAULT_COLOR} label="schraffiert = Fremdnutzung" stripes />
    </Stack>
  );
}
