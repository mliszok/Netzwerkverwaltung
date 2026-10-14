import { useEffect, useMemo } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Divider,
  Drawer,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Switch,
  Tooltip,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { api } from '../../api/client';
import { requestLeave } from '../../lib/unsavedChanges';
import { chainFromPort } from '../../lib/chain';
import { errorMessage, formatDateTime, vlanText } from '../../lib/format';
import { portStatusColor, portStatusLabel, statusColors } from '../../theme';
import { ConnectionChain } from '../ConnectionChain';
import { OutletOccupancy } from '../outlet/OutletOccupancy';
import { outletAtSwitchPort } from '../../lib/outletOccupancy';
import { StatusChip } from '../StatusChip';
import type { Port, SwitchModel, Vlan } from '../../types';
import { PortCabling } from './PortCabling';
import { PortEditor } from './PortEditor';
import { ObjectResources } from '../ObjectResources';
import { isSfpPort, isWanPort, switchInvalidationKeys } from './portUtils';

export interface PortDrawerProps {
  sw: SwitchModel;
  /** Geöffneter Port (null = geschlossen). */
  port: Port | null;
  canEdit: boolean;
  vlans: Vlan[];
  onClose: () => void;
  /** Vorheriger/nächster Port (undefined = nicht vorhanden). */
  onPrev?: () => void;
  onNext?: () => void;
}

const vlanLabel = (v: Vlan) => `VLAN ${v.vlanId} – ${v.name}`;

/** True, wenn die Tastatureingabe in einem Eingabefeld/Menü/Dialog landet (Pfeiltasten dort nicht abfangen). */
function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el?.closest?.(
    'input, textarea, select, [contenteditable="true"], [role="listbox"], [role="combobox"], [role="menu"], .MuiDialog-root, .MuiPopover-root',
  );
}

/**
 * Port-Detail als nicht-modaler Drawer (`variant="persistent"`, kein Backdrop):
 * die Kacheln bleiben klickbar, ←/→ blättern zum vorherigen/nächsten Port,
 * Esc schließt. Enthält Stammdaten-Editor, Schalter (Trunk/SFP/VLANs),
 * Verkabelung und die Verbindungskette (`chainFromPort`).
 */
export function PortDrawer({ sw, port, canEdit, vlans, onClose, onPrev, onNext }: PortDrawerProps) {
  const qc = useQueryClient();

  const updatePort = useMutation({
    mutationFn: async ({ portId, body }: { portId: number; body: Partial<Port> & { taggedVlanIds?: number[] } }) =>
      (await api.patch(`/ports/${portId}`, body)).data,
    onSuccess: async () => {
      await Promise.all(switchInvalidationKeys(sw.id).map((k) => qc.invalidateQueries({ queryKey: k })));
    },
  });

  // Tastatur: ←/→ blättern, Esc schließt – außer die Eingabe gehört einem Feld/Menü/Dialog.
  useEffect(() => {
    if (!port) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (isTypingTarget(e.target)) return;
      if (e.key === 'ArrowLeft' && onPrev) {
        e.preventDefault();
        requestLeave(onPrev);
      } else if (e.key === 'ArrowRight' && onNext) {
        e.preventDefault();
        requestLeave(onNext);
      } else if (e.key === 'Escape') requestLeave(onClose);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [port, onPrev, onNext, onClose]);

  const chain = useMemo(() => (port ? chainFromPort(port, sw) : []), [port, sw]);

  return (
    <Drawer
      anchor="right"
      variant="persistent"
      open={!!port}
      sx={{ displayPrint: 'none' }}
      slotProps={{
        paper: {
          role: 'complementary',
          'aria-label': port ? `Port ${port.name}` : 'Port-Details',
          sx: (t) => ({
            zIndex: t.zIndex.drawer + 2,
            width: { xs: '100vw', sm: 440 },
            maxWidth: '100vw',
            boxShadow: t.shadows[8],
          }),
        },
      }}
    >
      {port && (
        <Box sx={{ p: { xs: 2, sm: 3 }, pb: 10, height: '100%', overflowY: 'auto', boxSizing: 'border-box' }}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 0.5,
              mb: 2,
              position: 'sticky',
              top: 0,
              zIndex: 2,
              bgcolor: 'background.paper',
              py: 1,
              mt: -1,
            }}
          >
            <Tooltip title="Vorheriger Port (←)">
              <span>
                <IconButton size="small" onClick={() => onPrev && requestLeave(onPrev)} disabled={!onPrev} aria-label="Vorheriger Port">
                  <ChevronLeftIcon />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title="Nächster Port (→)">
              <span>
                <IconButton size="small" onClick={() => onNext && requestLeave(onNext)} disabled={!onNext} aria-label="Nächster Port">
                  <ChevronRightIcon />
                </IconButton>
              </span>
            </Tooltip>
            <Typography variant="h6" component="h2" sx={{ flex: 1, minWidth: 0, ml: 0.5 }} noWrap aria-live="polite">
              Port {port.name}
            </Typography>
            <IconButton onClick={() => requestLeave(onClose)} aria-label="Port-Details schließen (Esc)">
              <CloseIcon />
            </IconButton>
          </Box>

          {/* Kompakte Port-Infos für alle Rollen – auf Touch-Geräten der Ersatz für den Hover-Tooltip. */}
          {outletAtSwitchPort(port) && <Box sx={{ mb: 1 }}><OutletOccupancy outlet={outletAtSwitchPort(port)!} onlyShared /></Box>}
          <Stack spacing={0.75} sx={{ mb: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <StatusChip label={portStatusLabel[port.status]} color={portStatusColor[port.status]} />
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                }}
              >
                (automatisch)
              </Typography>
              <StatusChip
                variant="outlined"
                color={isSfpPort(port) ? statusColors.sfp : undefined}
                label={isSfpPort(port) ? 'SFP (Glasfaser/DAC)' : 'Kupfer (RJ45)'}
              />
              {port.linkActive != null && (
                <Tooltip title={port.linkStatusAt ? `Stand ${formatDateTime(port.linkStatusAt)}` : ''}>
                  <span>
                    <StatusChip
                      variant="outlined"
                      label={port.linkActive ? '● Link aktiv' : '● kein Link'}
                      color={port.linkActive ? statusColors.link.up : statusColors.link.down}
                    />
                  </span>
                </Tooltip>
              )}
            </Box>
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              VLAN: {vlanText(port) || '–'}
            </Typography>
            {!canEdit && port.description && (
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                Beschreibung: {port.description}
              </Typography>
            )}
            {!canEdit && (port.speed || port.duplex) && (
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                {[port.speed, port.duplex].filter(Boolean).join(' · ')}
              </Typography>
            )}
          </Stack>

          {(port.equipmentEndpoint?.connectionsA[0]?.b || port.equipmentEndpoint?.connectionsB[0]?.a) && (() => {
            const peer = port.equipmentEndpoint?.connectionsA[0]?.b ?? port.equipmentEndpoint?.connectionsB[0]?.a;
            return <Alert severity="info">Infrastrukturverbindung: {peer?.profile.switch?.hostname ?? peer?.profile.rackDevice?.name ?? peer?.profile.device?.name} · {peer?.name}<Button component={RouterLink} to={`/equipment/${peer?.profileId}`}>Gegenstelle öffnen</Button></Alert>;
          })()}
          {canEdit ? (
            <Stack spacing={2} sx={{ mb: 3 }}>
              <PortEditor key={port.id} port={port} />
              <Divider />
              <Typography variant="caption" color="text.secondary">Schalter und VLAN-Auswahl werden sofort gespeichert.</Typography>
              {updatePort.isError && (
                <Alert severity="error" onClose={() => updatePort.reset()}>
                  {errorMessage(updatePort.error)}
                </Alert>
              )}
              {/* Bei der SD-RED dürfen nur die WAN-Ports als Uplink markiert werden. */}
              {(sw.kind !== 'SD_RED' || isWanPort(port)) && (
                <FormControlLabel
                  control={
                    <Switch
                      checked={port.mode === 'TRUNK'}
                      disabled={updatePort.isPending}
                      onChange={(e) =>
                        updatePort.mutate({
                          portId: port.id,
                          body: { mode: (e.target.checked ? 'TRUNK' : 'ACCESS') as Port['mode'] },
                        })
                      }
                    />
                  }
                  label="Als Trunk/Uplink"
                />
              )}
              {/* Anschlussart nur beim klassischen Switch umschaltbar (SD-RED hat keine SFP-Slots). */}
              {sw.kind !== 'SD_RED' && (
                <FormControlLabel
                  control={
                    <Switch
                      checked={isSfpPort(port)}
                      disabled={updatePort.isPending}
                      onChange={(e) =>
                        updatePort.mutate({
                          portId: port.id,
                          body: { medium: (e.target.checked ? 'SFP' : 'COPPER') as Port['medium'] },
                        })
                      }
                    />
                  }
                  label="SFP-Port (Glasfaser)"
                />
              )}
              <FormControl size="small" fullWidth>
                <InputLabel id="port-vlan-label">VLAN (untagged/Access)</InputLabel>
                {/* Typ ausdruecklich angeben: MUI 9 leitet ihn sonst nur aus dem Wert ab. */}
                <Select<number | ''>
                  labelId="port-vlan-label"
                  label="VLAN (untagged/Access)"
                  value={port.vlanId ?? ''}
                  disabled={updatePort.isPending || sw.equipmentProfile?.type.capabilities.vlans === false}
                  onChange={(e) =>
                    updatePort.mutate({
                      portId: port.id,
                      body: { vlanId: e.target.value === '' ? null : Number(e.target.value) },
                    })
                  }
                >
                  <MenuItem value="">
                    <em>kein VLAN</em>
                  </MenuItem>
                  {vlans.map((v) => (
                    <MenuItem key={v.id} value={v.id}>
                      {vlanLabel(v)}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              <FormControl size="small" fullWidth>
                <InputLabel id="port-tagged-label">Getaggte VLANs</InputLabel>
                <Select
                  labelId="port-tagged-label"
                  multiple
                  label="Getaggte VLANs"
                  value={(port.taggedVlans ?? []).map((t) => t.vlan.id)}
                  disabled={updatePort.isPending || sw.equipmentProfile?.type.capabilities.vlans === false}
                  onChange={(e) => {
                    const val = e.target.value;
                    const ids = (typeof val === 'string' ? val.split(',').map(Number) : val) as number[];
                    updatePort.mutate({ portId: port.id, body: { taggedVlanIds: ids } });
                  }}
                  renderValue={(ids) =>
                    (ids as number[])
                      .map((id) => {
                        const v = vlans.find((x) => x.id === id);
                        return v ? vlanLabel(v) : String(id);
                      })
                      .join(', ')
                  }
                >
                  {vlans.map((v) => (
                    <MenuItem key={v.id} value={v.id}>
                      {vlanLabel(v)}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Stack>
          ) : (
            <Alert severity="info" sx={{ mb: 2 }}>
              Rolle „Leser" – Änderungen erfordern die Rolle Techniker oder Administrator.
            </Alert>
          )}

          {canEdit && (
            <>
              <Divider sx={{ mb: 2 }} />
              <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
                Verkabelung
              </Typography>
              <PortCabling key={port.id} port={port} sw={sw} />
              <Divider sx={{ my: 2 }} />
            </>
          )}

          <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
            Verbindungskette
          </Typography>
          {chain.length > 1 ? (
            <ConnectionChain steps={chain} />
          ) : (
            <Alert severity="warning">Dieser Port hat keine dokumentierte Verbindung.</Alert>
          )}

          <ObjectResources key={port.id} kind="port" objectId={port.id} />
          <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 3 }}>
            <Button size="small" startIcon={<ChevronLeftIcon />} onClick={() => onPrev && requestLeave(onPrev)} disabled={!onPrev}>
              Vorheriger Port
            </Button>
            <Button size="small" endIcon={<ChevronRightIcon />} onClick={() => onNext && requestLeave(onNext)} disabled={!onNext}>
              Nächster Port
            </Button>
          </Box>
        </Box>
      )}
      </Drawer>
  );
}
