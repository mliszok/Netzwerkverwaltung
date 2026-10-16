import { Chip, Stack, Typography } from '@mui/material';
import { statusColors } from '../../theme';
import { connectionLabels, portConnection } from '../../lib/connectionStatus';
import { ConnectionStatusChip } from '../ConnectionStatus';
import { StatusChip } from '../StatusChip';
import type { Port, ConnectionState } from '../../types';
import { isSfpPort } from './portUtils';

/**
 * Legende unter dem Port-Raster: nur die Port-Status, die im Raster tatsächlich
 * vorkommen (keine toten Werte wie „Reserviert"/„Fehler"), dazu die
 * SFP-Kennzeichnung und – sobald SNMP-Daten vorliegen – der Link-Status.
 * „Frei" und „Aktiv" werden immer gezeigt, damit die Legende auch bei einem
 * komplett freien oder komplett belegten Switch lesbar bleibt.
 */
export function PortLegend({ ports }: { ports: Port[] }) {
  const present = new Set<ConnectionState>(['FREE', 'CONNECTED']);
  for (const p of ports) present.add(portConnection(p).state);
  const statuses = (Object.keys(connectionLabels) as ConnectionState[]).filter(k => present.has(k));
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
        <span key={k} role="listitem"><ConnectionStatusChip count={ports.filter(port => portConnection(port).state === k).length} status={{ state: k, reason: 'Bewertung der dokumentierten Verkabelung; keine Aussage über die Erreichbarkeit.' }} /></span>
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
          <StatusChip label="● Link aktiv" color={statusColors.link.up} role="listitem" />
          <StatusChip label="○ kein Link" color={statusColors.link.down} role="listitem" />
          <StatusChip label="? Link unbekannt / veraltet" color="#616161" role="listitem" />
        </>
      )}
      <Typography variant="caption" color="text.secondary" sx={{ flexBasis: '100%' }}>Flächenfarbe: Dokumentation · kleiner Punkt: SNMP-Link, nach 15 Minuten veraltet. Ein aktiver Link bestätigt nicht jedes Gerät an einer geteilten Dose.</Typography>
    </Stack>
  );
}
