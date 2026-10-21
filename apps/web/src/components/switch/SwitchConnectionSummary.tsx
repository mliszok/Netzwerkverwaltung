import { Box, Stack, Typography } from '@mui/material';
import SettingsEthernetIcon from '@mui/icons-material/SettingsEthernet';
import SwapVertIcon from '@mui/icons-material/SwapVert';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import RemoveIcon from '@mui/icons-material/Remove';
import type { ConnectionState, ConnectionSummary } from '../../types';

const groups: ConnectionState[][] = [
  ['FREE', 'UPLINK'],
  ['CONNECTED', 'PATCHED', 'EXTERNAL', 'NOT_REQUIRED'],
  ['INCOMPLETE', 'ERROR'],
];
const icons = {
  FREE: SettingsEthernetIcon,
  UPLINK: SwapVertIcon,
  CONNECTED: CheckCircleOutlineIcon,
  PATCHED: RadioButtonUncheckedIcon,
  EXTERNAL: OpenInNewIcon,
  NOT_REQUIRED: RemoveIcon,
  INCOMPLETE: WarningAmberIcon,
  ERROR: ErrorOutlineIcon,
};
const labels: Record<ConnectionState, (count: number) => string> = {
  FREE: count => `${count} frei`,
  UPLINK: count => `${count} ${count === 1 ? 'Uplink' : 'Uplinks'}`,
  CONNECTED: count => `${count} zugeordnet`,
  PATCHED: count => `${count} ohne Gerät`,
  EXTERNAL: count => `${count} extern`,
  NOT_REQUIRED: count => `${count} ohne Kabelbedarf`,
  INCOMPLETE: count => `${count} ${count === 1 ? 'Verbindung' : 'Verbindungen'} unvollständig`,
  ERROR: count => `${count} ${count === 1 ? 'gestörte Verbindung' : 'gestörte Verbindungen'}`,
};

/** Ruhige Textzeilen unter dem Hostnamen; Dokumentation, keine Live-Link-Prüfung. */
export function SwitchConnectionSummary({ counts }: { counts?: ConnectionSummary }) {
  if (!counts) return null;
  return (
    <Stack spacing={0.375} role="group" aria-label="Dokumentierte Portbelegung" sx={{ minWidth: 0 }}>
      {groups.map((states, index) => {
        const present = states.filter(state => (counts[state] ?? 0) > 0);
        if (!present.length) return null;
        return (
          <Stack key={index} direction="row" useFlexGap sx={{ flexWrap: 'wrap', columnGap: 1.25, rowGap: 0.375 }}>
            {present.map(state => {
              const Icon = icons[state];
              return (
                <Typography
                  key={state}
                  component="span"
                  variant="caption"
                  sx={theme => ({
                    display: 'inline-flex', alignItems: 'center', gap: 0.5, fontSize: '0.75rem', lineHeight: 1.5,
                    color: state === 'CONNECTED' ? (theme.palette.mode === 'dark' ? '#81c784' : '#256429')
                      : state === 'PATCHED' ? (theme.palette.mode === 'dark' ? '#ffd54f' : '#795500')
                      : state === 'INCOMPLETE' ? (theme.palette.mode === 'dark' ? '#ffb74d' : '#9a4600')
                      : state === 'ERROR' ? (theme.palette.mode === 'dark' ? '#ef9a9a' : '#b71c1c')
                      : theme.palette.text.secondary,
                  })}
                >
                  <Icon aria-hidden sx={{ fontSize: 14, flexShrink: 0 }} />
                  <Box component="span">{labels[state](counts[state]!)}</Box>
                </Typography>
              );
            })}
          </Stack>
        );
      })}
    </Stack>
  );
}
