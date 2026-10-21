import { Box, Chip, Stack, Typography } from '@mui/material';
import { statusColors } from '../../theme';
import { connectionLabels, portConnection } from '../../lib/connectionStatus';
import { ConnectionStatusChip } from '../ConnectionStatus';
import { StatusChip } from '../StatusChip';
import type { Port, ConnectionState } from '../../types';
import { isSfpPort } from './portUtils';

const DOCUMENTATION_REASON = 'Bewertung der dokumentierten Verkabelung; keine Aussage über die Erreichbarkeit.';

/** Portzahlen und Farblegende sind getrennt; ein Nullwert ist kein Erfolgsstatus. */
export function PortLegend({ ports }: { ports: Port[] }) {
  const counts = new Map<ConnectionState, number>();
  for (const port of ports) {
    const state = portConnection(port).state;
    counts.set(state, (counts.get(state) ?? 0) + 1);
  }
  const statuses = (Object.keys(connectionLabels) as ConnectionState[]).filter(
    (state) => state === 'FREE' || state === 'CONNECTED' || counts.has(state),
  );
  return (
    <Box sx={{ mt: 2 }}>
      <Typography variant="subtitle2" sx={{ mb: 0.75 }}>
        Portbelegung laut Dokumentation
      </Typography>
      <Stack
        direction="row"
        spacing={1}
        useFlexGap
        sx={{ flexWrap: 'wrap' }}
        role="list"
        aria-label="Dokumentierte Portbelegung"
      >
        {statuses.map((state) => (
          <span key={state} role="listitem">
            <ConnectionStatusChip count={counts.get(state) ?? 0} status={{ state, reason: DOCUMENTATION_REASON }} />
          </span>
        ))}
      </Stack>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
        Gezählt werden Switch-Ports, keine Geräte. Der SNMP-Link wird separat angezeigt.
      </Typography>
      <Box component="details" sx={{ mt: 1 }}>
        <Typography component="summary" variant="body2" sx={{ cursor: 'pointer', py: 1 }}>
          Farblegende & Erklärung
        </Typography>
        <Stack
          direction="row"
          spacing={1}
          useFlexGap
          sx={{ flexWrap: 'wrap', my: 1 }}
          role="list"
          aria-label="Farblegende"
        >
          {statuses.map((state) => (
            <span key={state} role="listitem">
              <ConnectionStatusChip status={{ state, reason: DOCUMENTATION_REASON }} />
            </span>
          ))}
          {ports.some(isSfpPort) && (
            <Chip
              size="small"
              label="SFP-Port"
              variant="outlined"
              role="listitem"
              sx={{ border: '2px dashed ' + statusColors.sfp, color: statusColors.sfp, fontWeight: 600 }}
            />
          )}
          {ports.some((port) => port.linkActive != null) && (
            <>
              <StatusChip label="● Link aktiv" color={statusColors.link.up} role="listitem" />
              <StatusChip label="○ kein Link" color={statusColors.link.down} role="listitem" />
              <StatusChip label="? Link unbekannt / veraltet" color="#616161" role="listitem" />
            </>
          )}
        </Stack>
        <Typography variant="body2" color="text.secondary">
          Vollständig zugeordnet: Vom Switch-Port ist ein Endgerät oder Infrastrukturziel direkt oder über die
          Verkabelung dokumentiert. Telefon und PC an einer gemeinsam genutzten Dose zählen zusammen als ein Port.
          Trunks und Uplinks sind eine eigene Kategorie. Eine grüne Fläche bestätigt weder einen aktiven Link noch die
          Erreichbarkeit des Geräts. Die Flächenfarbe zeigt die Dokumentation; der kleine Punkt zeigt den SNMP-Link.
          SNMP-Abfragen gelten nach 15 Minuten als veraltet.
        </Typography>
      </Box>
    </Box>
  );
}
