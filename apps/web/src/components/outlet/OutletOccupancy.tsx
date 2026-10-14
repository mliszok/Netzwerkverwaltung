import { useId, useState } from 'react';
import { Box, Chip, List, ListItem, ListItemText, Popover, Typography } from '@mui/material';
import DevicesIcon from '@mui/icons-material/Devices';
import { Link as RouterLink } from 'react-router-dom';
import { labelDeviceStatus, labelDeviceType } from '../../lib/labels';
import type { Outlet } from '../../types';

type OutletRef = Pick<Outlet, 'id' | 'label' | 'devices'>;

/** Belegung aus tatsächlichen Zuordnungen; keine Aussage über Erreichbarkeit. */
export function OutletOccupancy({
  outlet,
  onlyShared = false,
  compact = false,
}: {
  outlet: OutletRef;
  onlyShared?: boolean;
  compact?: boolean;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const id = useId();
  if (!outlet.devices) return null;
  const devices = outlet.devices;
  const shared = devices.length > 1;
  if (onlyShared && !shared) return null;
  const label = shared
    ? compact
      ? `geteilt · ${devices.length}`
      : `${devices.length} Geräte · geteilt`
    : devices.length === 1
      ? '1 Gerät'
      : 'Frei';
  return (
    <>
      <Chip
        size="small"
        color={shared ? 'info' : 'default'}
        variant={shared ? 'filled' : 'outlined'}
        icon={shared ? <DevicesIcon /> : undefined}
        label={label}
        aria-label={`Datendose ${outlet.label}: ${label}${devices.length ? ', Geräte anzeigen' : ''}`}
        aria-haspopup={devices.length ? 'dialog' : undefined}
        aria-expanded={devices.length ? !!anchor : undefined}
        aria-controls={anchor ? id : undefined}
        onClick={
          devices.length
            ? (event) => {
                event.preventDefault();
                event.stopPropagation();
                setAnchor(event.currentTarget);
              }
            : undefined
        }
        sx={{ flexShrink: 0, maxWidth: '100%' }}
      />
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{
          paper: {
            id,
            role: 'dialog',
            'aria-label': `Geräte an Datendose ${outlet.label}`,
            sx: { p: 2, maxWidth: 'calc(100vw - 32px)', width: 330 },
          },
        }}
        onClick={(event) => event.stopPropagation()}
      >
        <Typography variant="subtitle2">
          Datendose {outlet.label} · {label}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          Zugeordnete Geräte; der Online-Status wird hier nicht geprüft.
        </Typography>
        <List dense disablePadding>
          {devices.map((device) => (
            <ListItem
              key={device.id}
              component={RouterLink}
              to={`/devices/${device.id}`}
              onClick={() => setAnchor(null)}
              sx={{ color: 'inherit', textDecoration: 'none', borderRadius: 1, '&:hover': { bgcolor: 'action.hover' } }}
            >
              <ListItemText
                primary={device.name}
                secondary={[labelDeviceType(device.type), labelDeviceStatus(device.status)].join(' · ')}
              />
            </ListItem>
          ))}
        </List>
      </Popover>
    </>
  );
}

/** Zusätzliche Information an einer Portkachel, deren Statusfarbe erhalten bleibt. */
export function SharedOutletCount({ outlet }: { outlet?: OutletRef | null }) {
  const count = outlet?.devices?.length ?? 0;
  if (count < 2) return null;
  return (
    <Box
      component="span"
      aria-hidden
      sx={{
        position: 'absolute',
        bottom: -4,
        right: -4,
        minWidth: 12,
        height: 12,
        px: 0.125,
        borderRadius: 0.5,
        bgcolor: 'info.main',
        color: 'info.contrastText',
        fontSize: 9,
        fontWeight: 700,
        lineHeight: '12px',
        boxShadow: '0 0 0 1px rgba(0,0,0,.3)',
      }}
    >
      {count}
    </Box>
  );
}
