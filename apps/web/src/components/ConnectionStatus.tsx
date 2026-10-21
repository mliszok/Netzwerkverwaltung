import { Box, Stack, Tooltip, Typography } from '@mui/material';
import type { ConnectionStatus, ConnectionSummary, Device, Port } from '../types';
import {
  connectionColors,
  connectionCountLabel,
  connectionLabels,
  connectionSymbols,
  deviceConnectionLabels,
  observedLink,
  useObservationTime,
} from '../lib/connectionStatus';
import { formatDateTime } from '../lib/format';
import { StatusChip } from './StatusChip';

export function ConnectionStatusChip({
  status,
  device = false,
  count,
}: {
  status: ConnectionStatus;
  device?: boolean;
  count?: number;
}) {
  const label = (device ? deviceConnectionLabels : connectionLabels)[status.state];
  return (
    <Tooltip title={status.reason} describeChild>
      <Box component="span" sx={{ display: 'inline-flex', maxWidth: '100%' }}>
        <StatusChip
          icon={
            <Box component="span" aria-hidden sx={{ fontSize: 13, ml: '7px !important', color: 'inherit !important' }}>
              {count === 0 ? '–' : connectionSymbols[status.state]}
            </Box>
          }
          label={count == null ? label : device ? `${count} ${label}` : connectionCountLabel(status.state, count)}
          sx={{
            maxWidth: '100%',
            height: 'auto',
            minHeight: 24,
            '& .MuiChip-label': { whiteSpace: 'normal', py: 0.25 },
          }}
          color={
            count === 0
              ? connectionColors.FREE
              : device && status.state === 'INCOMPLETE'
                ? connectionColors.PATCHED
                : connectionColors[status.state]
          }
        />
      </Box>
    </Tooltip>
  );
}

export function ConnectionCounts({ counts, compact = false }: { counts?: ConnectionSummary; compact?: boolean }) {
  if (!counts) return null;
  return (
    <Stack direction="row" useFlexGap spacing={0.75} sx={{ flexWrap: 'wrap' }} aria-label="Dokumentierte Portbelegung">
      {(Object.keys(connectionLabels) as (keyof ConnectionSummary)[])
        .filter((state) => (counts[state] ?? 0) > 0)
        .map((state) => (
          <StatusChip
            key={state}
            label={`${connectionSymbols[state]} ${compact ? `${counts[state]} ${{ CONNECTED: 'zugeordnet', PATCHED: 'ohne Gerät', INCOMPLETE: 'unvollständig', ERROR: 'gestört', FREE: 'frei', UPLINK: 'Uplinks', NOT_REQUIRED: 'nicht vorgesehen', EXTERNAL: 'extern' }[state]}` : connectionCountLabel(state, counts[state]!)}`}
            color={connectionColors[state]}
          />
        ))}
    </Stack>
  );
}

export function LinkStatus({
  port,
  details = false,
}: {
  port: Pick<Port, 'linkActive' | 'linkStatusAt'>;
  details?: boolean;
}) {
  const now = useObservationTime();
  const link = observedLink(port, now);
  const stand = port.linkStatusAt
    ? `Letzte Abfrage: ${formatDateTime(port.linkStatusAt)}`
    : 'Noch keine SNMP-Link-Abfrage vorhanden.';
  return (
    <Box>
      <Tooltip
        title={`${stand}. Abfragen gelten nach 15 Minuten als veraltet. Ein Link bestätigt nicht die Erreichbarkeit einzelner Endgeräte.`}
        describeChild
      >
        <span>
          <StatusChip
            label={`${link.state === 'UP' ? '●' : link.state === 'DOWN' ? '○' : '?'} ${link.label}`}
            color={link.color}
          />
        </span>
      </Tooltip>
      {details && (
        <Typography variant="caption" sx={{ display: 'block' }} color="text.secondary">
          {stand}
          {link.state === 'STALE' ? ' · älter als 15 Minuten' : ''}
        </Typography>
      )}
    </Box>
  );
}

export function DeviceConnection({ device, details = false }: { device: Device; details?: boolean }) {
  const status = device.connectionStatus;
  if (!status) return null;
  return (
    <Stack spacing={0.5} sx={{ alignItems: 'flex-start', maxWidth: '100%', minWidth: 0, overflowWrap: 'anywhere' }}>
      <ConnectionStatusChip status={status} device />
      {details && (
        <Typography variant="body2" color="text.secondary">
          {status.reason}
        </Typography>
      )}
      {details &&
        device.connectionPorts?.map((port) => (
          <Box key={port.id}>
            <Typography variant="caption">{port.name ? `Switch-Port ${port.name}` : 'Switch-Port'} · SNMP</Typography>
            <LinkStatus port={port} details />
          </Box>
        ))}
    </Stack>
  );
}
