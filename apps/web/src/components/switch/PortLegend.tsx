import { Chip, Stack } from '@mui/material';
import { portStatusColor, portStatusLabel, statusColors } from '../../theme';
import { StatusChip } from '../StatusChip';
import type { Port } from '../../types';
import { isSfpPort } from './portUtils';

/**
 * Legende unter dem Port-Raster: nur die Port-Status, die im Raster tatsächlich
 * vorkommen (keine toten Werte wie „Reserviert"/„Fehler"), dazu die
 * SFP-Kennzeichnung und – sobald SNMP-Daten vorliegen – der Link-Status.
 * „Frei" und „Aktiv" werden immer gezeigt, damit die Legende auch bei einem
 * komplett freien oder komplett belegten Switch lesbar bleibt.
 */
export function PortLegend({ ports }: { ports: Port[] }) {
  const present = new Set<string>(['FREE', 'ACTIVE']);
  for (const p of ports) present.add(p.status);
  const statuses = Object.keys(portStatusLabel).filter((k) => present.has(k));
  const hasSfp = ports.some(isSfpPort);
  const hasLink = ports.some((p) => p.linkActive != null);
  return (
    <Stack
      direction="row"
      spacing={1}
      useFlexGap
      sx={{ mt: 2, flexWrap: 'wrap', rowGap: 1 }}
      aria-label="Legende"
      role="list"
    >
      {statuses.map((k) => (
        <StatusChip key={k} label={portStatusLabel[k]} color={portStatusColor[k]} role="listitem" />
      ))}
      {hasSfp && (
        <Chip
          size="small"
          label="SFP-Port"
          variant="outlined"
          role="listitem"
          sx={{ border: `2px dashed ${statusColors.sfp}`, color: statusColors.sfp, fontWeight: 600 }}
        />
      )}
      {hasLink && (
        <>
          <StatusChip variant="outlined" label="● Link aktiv" color={statusColors.link.up} role="listitem" />
          <StatusChip variant="outlined" label="● kein Link" color={statusColors.link.down} role="listitem" />
        </>
      )}
    </Stack>
  );
}
