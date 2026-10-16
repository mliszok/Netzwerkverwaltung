import { isDiscovered } from '../../lib/discovery';
import { useCallback, useId, useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Divider,
  FormControlLabel,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import PlaylistAddIcon from '@mui/icons-material/PlaylistAdd';
import { api } from '../../api/client';
import { useUnsavedChanges } from '../../lib/unsavedChanges';
import { queryKeys, useDetail, useDevices, useOutlets, usePatchPanels, useSwitches } from '../../api/queries';
import { chainIcons, panelPortPath } from '../../lib/chain';
import { errorMessage } from '../../lib/format';
import { DEVICE_TYPES } from '../../lib/labels';
import { useCurrentTenant } from '../../store/tenant';
import { EntitySelect } from '../EntitySelect';
import { EntityLink } from '../EntityLink';
import type { DeviceType, PatchPanel, Port, SwitchModel } from '../../types';
import { PatchPlanAddDialog } from './PatchPlanAddDialog';
import { switchInvalidationKeys } from './portUtils';

export interface PortCablingProps {
  port: Port;
  sw: SwitchModel;
}

/** Kopfzeile eines Abschnitts mit Symbol. */
function SectionTitle({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <Stack
      direction="row"
      spacing={0.75}
      sx={{
        alignItems: 'center',
        color: 'text.secondary',
      }}
    >
      <Box sx={{ display: 'flex' }} aria-hidden>
        {icon}
      </Box>
      <Typography variant="caption" component="h4" sx={{ fontWeight: 600 }}>
        {children}
      </Typography>
    </Stack>
  );
}

/** Eine bestehende Verbindung mit „Trennen"-Schaltfläche. */
function Connected({
  icon,
  children,
  onDisconnect,
  disabled,
  label,
}: {
  icon: ReactNode;
  children: ReactNode;
  onDisconnect: () => void;
  disabled: boolean;
  label: string;
}) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
      <Box sx={{ display: 'flex', color: 'text.secondary' }} aria-hidden>
        {icon}
      </Box>
      <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }} component="div">
        {children}
      </Typography>
      <Button
        size="small"
        color="error"
        startIcon={<LinkOffIcon />}
        disabled={disabled}
        onClick={onDisconnect}
        aria-label={label}
      >
        Trennen
      </Button>
    </Box>
  );
}

type LazyList = 'panels' | 'outlets' | 'devices' | 'switches';

/**
 * Hülle um ein Auswahlfeld, dessen Volliste erst bei Bedarf geladen wird: Zeigen
 * (Vorladen) oder Fokus auf das Feld aktiviert die zugehörige Abfrage.
 */
function LazyField({
  list,
  onActivate,
  children,
}: {
  list: LazyList;
  onActivate: (list: LazyList) => void;
  children: ReactNode;
}) {
  return (
    <Box onPointerEnter={() => onActivate(list)} onPointerDownCapture={() => onActivate(list)} onFocusCapture={() => onActivate(list)}>
      {children}
    </Box>
  );
}

/**
 * Verkabelung eines Switch-Ports: direkte Port-Verbindung (Uplink), Patchfeld
 * (→ Datendose) und direkt angeschlossenes Endgerät. Patchfeld und direktes Endgerät
 * schließen sich aus (Backend antwortet sonst 400) – der jeweils andere
 * Abschnitt ist dann deaktiviert und erklärt warum.
 *
 * Verben: Patchfeld/Datendose/Uplink „Verbinden"/„Trennen", Endgerät „Anschließen"/„Trennen".
 *
 * Die vier Volllisten (Patchfelder, Datendosen, Geräte, Netzwerkgeräte) werden NICHT
 * beim Öffnen des Ports geladen, sondern erst, wenn der jeweilige Abschnitt ein
 * Auswahlfeld zeigt UND der Benutzer es ansteuert (Zeigen/Fokus, siehe LazyField).
 */
export function PortCabling({ port, sw }: PortCablingProps) {
  const qc = useQueryClient();
  const tenant = useCurrentTenant();
  const siteId = sw.rack?.room?.floor?.building?.site?.id;

  const [panelId, setPanelId] = useState<number | ''>('');
  const [ppPortId, setPpPortId] = useState<number | ''>('');
  const [outletId, setOutletId] = useState<number | ''>('');
  const [allOutletSites, setAllOutletSites] = useState(false);
  const [targetSwitchId, setTargetSwitchId] = useState<number | ''>('');
  const [targetPortId, setTargetPortId] = useState<number | ''>('');
  const [deviceId, setDeviceId] = useState<number | ''>('');
  const [directDeviceOpen, setDirectDeviceOpen] = useState(!!port.device);
  const [createDeviceOpen, setCreateDeviceOpen] = useState(false);
  const [deviceName, setDeviceName] = useState('');
  const [deviceType, setDeviceType] = useState<DeviceType | ''>('');
  const directDeviceHintId = useId();
  const directDeviceFieldsId = useId();
  const [planOpen, setPlanOpen] = useState(false);
  const [error, setError] = useState<string>();

  const pp = port.patchPanelPort;
  // Exklusivität: Patchfeld ↔ direktes Endgerät ↔ direkte Port-Verbindung.
  const directBlocked = !!pp || !!port.device;
  const panelBlockedBy = port.device ? 'Endgerät' : port.linkedPort ? 'Uplink' : null;
  const deviceBlockedBy = pp ? 'Patchfeld' : port.linkedPort ? 'Uplink' : null;

  // Welche Auswahlfelder sind überhaupt sichtbar? Nur dann darf ihre Liste geladen werden.
  const needs: Record<LazyList, boolean> = {
    panels: !pp && !panelBlockedBy,
    outlets: !!pp && !pp.linkedPanelPort && !pp.outlet,
    devices: directDeviceOpen && !createDeviceOpen && !port.device && !deviceBlockedBy,
    switches: !port.linkedPort && !directBlocked,
  };
  // … und erst laden, wenn der Benutzer das Feld ansteuert.
  const [activated, setActivated] = useState<ReadonlySet<LazyList>>(new Set());
  const activate = useCallback((list: LazyList) => {
    setActivated((prev) => (prev.has(list) ? prev : new Set([...prev, list])));
  }, []);
  const wants = (list: LazyList) => needs[list] && activated.has(list);

  const { data: switches } = useSwitches({ enabled: wants('switches') });
  const { data: panels } = usePatchPanels({ enabled: wants('panels') });
  // Dosen bleiben raumübergreifend wählbar, werden unten aber wie im
  // Patchfeld-Dialog standardmäßig auf den Standort des Switches eingegrenzt.
  const { data: outlets } = useOutlets({ enabled: wants('outlets') });
  const { data: devices } = useDevices({ enabled: wants('devices') });
  const { data: targetSwitch } = useDetail<SwitchModel>(
    queryKeys.switches.detail(targetSwitchId),
    `/switches/${targetSwitchId}`,
    { enabled: targetSwitchId !== '' },
  );
  const { data: panel } = useDetail<PatchPanel>(queryKeys.patchpanels.detail(panelId), `/patchpanels/${panelId}`, {
    enabled: panelId !== '',
  });

  const invalidate = async () => {
    const keys = [
      ...switchInvalidationKeys(sw.id),
      queryKeys.devices.all,
      queryKeys.outlets.all,
      queryKeys.patchpanels.details,
      ...(targetSwitchId !== '' ? [queryKeys.switches.detail(targetSwitchId)] : []),
      ...(port.linkedPort ? [queryKeys.switches.detail(port.linkedPort.switchId)] : []),
    ];
    await Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: k })));
  };

  const resetDeviceFields = () => {
    setDeviceId('');
    setCreateDeviceOpen(false);
    setDeviceName('');
    setDeviceType('');
  };

  const linkDirect = useMutation({
    mutationFn: async (target: number | null) =>
      (await api.patch(`/ports/${port.id}/direct-link`, { targetPortId: target })).data,
    onSuccess: async (_, target) => {
      await invalidate();
      if (target != null) {
        setDirectDeviceOpen(false);
        resetDeviceFields();
      }
      setTargetSwitchId('');
      setTargetPortId('');
      setError(undefined);
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const linkPanel = useMutation({
    mutationFn: async (patchPanelPortId: number | null) =>
      (await api.patch(`/ports/${port.id}`, { patchPanelPortId })).data,
    onSuccess: async (_, patchPanelPortId) => {
      await invalidate();
      if (patchPanelPortId != null) {
        setDirectDeviceOpen(false);
        resetDeviceFields();
      }
      setPanelId('');
      setPpPortId('');
      setError(undefined);
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const linkOutlet = useMutation({
    mutationFn: async ({ panelPortId, outlet }: { panelPortId: number; outlet: number | null }) =>
      (await api.patch(`/patchpanels/ports/${panelPortId}/link`, { outletId: outlet })).data,
    onSuccess: async () => {
      await invalidate();
      setOutletId('');
      setError(undefined);
    },
    onError: (e) => setError(errorMessage(e)),
  });
  // Gerät direkt am Switch-Port an-/abklemmen (setzt Device.portId).
  const linkDevice = useMutation({
    mutationFn: async ({ devId, portId }: { devId: number; portId: number | null }) =>
      (await api.patch(`/devices/${devId}`, { portId })).data,
    onSuccess: async () => {
      await invalidate();
      resetDeviceFields();
      setDirectDeviceOpen(true);
      setError(undefined);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const createDevice = useMutation({
    mutationFn: async () => {
      if (!directDeviceOpen || deviceBlockedBy || port.device)
        throw new Error('Dieser Port ist nicht für einen Direktanschluss frei.');
      const name = deviceName.trim();
      if (!name || !deviceType) throw new Error('Name und Gerätetyp sind erforderlich.');
      return (await api.post('/devices', { name, type: deviceType, status: 'ACTIVE', portId: port.id })).data;
    },
    onSuccess: async () => {
      await invalidate();
      resetDeviceFields();
      setDirectDeviceOpen(true);
      setError(undefined);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const busy =
    linkDirect.isPending ||
    linkPanel.isPending ||
    linkOutlet.isPending ||
    linkDevice.isPending ||
    createDevice.isPending;
  useUnsavedChanges(createDeviceOpen && (!!deviceName || !!deviceType), 'Direkt angeschlossenes Gerät', () => createDevice.mutateAsync());

  const deviceOptions = (devices ?? [])
    .filter((d) => d.outletId == null && (d.portId == null || d.portId === port.id))
    .map((d) => ({ id: d.id, label: d.name, sub: d.ipAddress ?? undefined, group: d.room?.name ?? 'Ohne Raum' }));
  const selectedDeviceId = deviceOptions.some((d) => d.id === deviceId) ? deviceId : '';

  // Freie Patchfeld-Ports des gewählten Patchfelds (ohne Switch-Port und ohne Strecke).
  const freePanelPorts = (panel?.ports ?? []).filter((p) => !p.switchPort && !p.linkedPanelPortId);
  const directTargetSwitches = (switches ?? [])
    .filter((s) => s.id !== sw.id)
    // Nur Netzwerkgeräte am Standort des aktuellen Ports anbieten (sofern bekannt).
    .filter((s) => siteId == null || s.rack?.room?.floor?.building?.site?.id === siteId)
    .map((s) => ({ id: s.id, label: s.hostname, sub: s.kind === 'SD_RED' ? 'SD-RED' : 'Switch' }));
  const directTargetPorts = (targetSwitch?.ports ?? [])
    .filter((p) => p.id !== port.id)
    .map((p) => {
      const busyReason = p.linkedPort
        ? 'direkt verbunden'
        : p.patchPanelPort
          ? 'Patchfeld'
          : p.device
            ? 'Endgerät'
            : undefined;
      return { id: p.id, label: p.name, sub: busyReason, disabled: !!busyReason };
    });

  const outletOptions = useMemo(
    () =>
      (outlets ?? [])
        .filter((o) => !o.patchPanelPort)
        .filter((o) => allOutletSites || siteId == null || o.room?.floor?.building?.site?.id === siteId)
        .map((o) => ({ id: o.id, label: o.label, group: o.room?.name ?? 'Ohne Raum' })),
    [outlets, allOutletSites, siteId],
  );
  // Auch nach einer Aktualisierung der Daten darf keine ausgeblendete oder
  // inzwischen belegte Dose über eine alte Auswahl verbunden werden.
  const selectedOutletId = outletOptions.some((o) => o.id === outletId) ? outletId : '';

  const patchPlanning = !!tenant?.patchPlanningEnabled;

  return (
    <Stack spacing={1.5} component="section" aria-label="Verkabelung">
      {error && (
        <Alert severity="error" onClose={() => setError(undefined)}>
          {error}
        </Alert>
      )}

      {/* --- Patchfeld -------------------------------------------------- */}
      <SectionTitle icon={chainIcons.panel}>Patchfeld</SectionTitle>
      {pp ? (
        <>
          <Connected
            icon={chainIcons.panel}
            disabled={busy}
            label="Verbindung zum Patchfeld-Port trennen"
            onDisconnect={() => linkPanel.mutate(null)}
          >
            <EntityLink to={panelPortPath(pp.patchPanel?.id ?? pp.patchPanelId, pp.number)}>
              {pp.patchPanel?.name ?? 'Patchfeld'}
            </EntityLink>
            {' · '}Port {pp.number}
          </Connected>
          {pp.linkedPanelPort ? (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, pl: 2 }}>
              <Box sx={{ display: 'flex', color: 'text.secondary' }} aria-hidden>
                {chainIcons.link}
              </Box>
              <Typography variant="body2" component="div">
                Strecke →{' '}
                <EntityLink
                  to={panelPortPath(
                    pp.linkedPanelPort.patchPanel?.id ?? pp.linkedPanelPort.patchPanelId,
                    pp.linkedPanelPort.number,
                  )}
                >
                  {pp.linkedPanelPort.patchPanel?.name ?? 'Patchfeld'}
                </EntityLink>
                {' · '}Port {pp.linkedPanelPort.number}
                {pp.linkedPanelPort.outlet ? ` → Datendose ${pp.linkedPanelPort.outlet.label}` : ''}
              </Typography>
            </Box>
          ) : pp.outlet ? (
            <Box sx={{ pl: 2 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Box sx={{ display: 'flex', color: 'text.secondary' }} aria-hidden>{chainIcons.outlet}</Box>
                <Typography variant="body2" component="div">
                Datendose <EntityLink to={`/outlets/${pp.outlet.id}`}>{pp.outlet.label}</EntityLink>
                {pp.outlet.room ? (
                  <>
                    {' '}
                    · <EntityLink to={`/rooms/${pp.outlet.room.id}`}>{pp.outlet.room.name}</EntityLink>
                  </>
                ) : (
                  ''
                )}
                </Typography>
              </Box>
            </Box>
          ) : (
            <Stack spacing={1} sx={{ pl: 2 }}>
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                }}
              >
                Datendose am Patchfeld-Port {pp.number} verbinden:
              </Typography>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Box sx={{ flex: 1 }}>
                  <LazyField list="outlets" onActivate={activate}>
                    <EntitySelect
                      label="Datendose"
                      value={selectedOutletId}
                      onChange={setOutletId}
                      placeholder="suchen …"
                      options={outletOptions}
                    />
                  </LazyField>
                </Box>
                <Button
                  size="small"
                  variant="contained"
                  disabled={busy || selectedOutletId === ''}
                  onClick={() => linkOutlet.mutate({ panelPortId: pp.id, outlet: Number(selectedOutletId) })}
                >
                  Verbinden
                </Button>
              </Box>
              {siteId != null && (
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={allOutletSites}
                      disabled={busy}
                      onChange={(e) => {
                        const showAll = e.target.checked;
                        setAllOutletSites(showAll);
                        if (
                          !showAll &&
                          !outlets?.some((o) => o.id === outletId && o.room?.floor?.building?.site?.id === siteId)
                        ) {
                          setOutletId('');
                        }
                      }}
                    />
                  }
                  label={<Typography variant="body2">Datendosen aller Standorte anzeigen</Typography>}
                />
              )}
            </Stack>
          )}
        </>
      ) : panelBlockedBy ? (
        <Alert severity="info" icon={false} sx={{ py: 0.5 }}>
          {panelBlockedBy === 'Endgerät'
            ? 'An diesem Port ist ein Endgerät direkt angeschlossen. Eine Patchfeld-Verbindung ist erst möglich, wenn das Endgerät getrennt ist (Patchfeld und direktes Endgerät schließen sich aus).'
            : 'Dieser Port ist direkt mit einem anderen Netzwerkgeräte verbunden. Für eine Patchfeld-Verbindung zuerst den Uplink trennen.'}
        </Alert>
      ) : (
        <>
          <LazyField list="panels" onActivate={activate}>
            <EntitySelect
              label="Patchfeld"
              value={panelId}
              onChange={(id) => {
                setPanelId(id);
                setPpPortId('');
              }}
              placeholder="suchen …"
              options={(panels ?? [])
                // Nur Patchfelder am Standort des Switches anbieten (sofern bekannt).
                .filter((p) => siteId == null || p.rack?.room?.floor?.building?.site?.id === siteId)
                .map((p) => ({
                  id: p.id,
                  label: p.name,
                  sub: [p.medium === 'FIBER' ? 'Glasfaser' : 'Kupfer', p.rack?.name].filter(Boolean).join(' · '),
                }))}
            />
          </LazyField>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box sx={{ flex: 1 }}>
              <EntitySelect
                label="Patchfeld-Port"
                disabled={panelId === ''}
                value={ppPortId}
                onChange={setPpPortId}
                options={freePanelPorts.map((p) => ({
                  id: p.id,
                  label: `Port ${p.number}`,
                  sub: p.outlet
                    ? `Datendose ${p.outlet.label}${p.outlet.room ? ` · ${p.outlet.room.name}` : ''}`
                    : 'ohne Datendose',
                }))}
              />
            </Box>
            <Button
              size="small"
              variant="contained"
              disabled={busy || ppPortId === ''}
              onClick={() => linkPanel.mutate(Number(ppPortId))}
            >
              Verbinden
            </Button>
          </Box>
          {panelId !== '' && panel && freePanelPorts.length === 0 && (
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
              }}
            >
              Keine freien Ports in diesem Patchfeld.
            </Typography>
          )}
        </>
      )}
      {patchPlanning && (
        <Box>
          <Button size="small" startIcon={<PlaylistAddIcon />} onClick={() => setPlanOpen(true)}>
            In Patchplan aufnehmen
          </Button>
          <PatchPlanAddDialog open={planOpen} onClose={() => setPlanOpen(false)} port={port} sw={sw} />
        </Box>
      )}

      <Divider />

      {/* --- Endgerät (direkt) ------------------------------------------ */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
        <SectionTitle icon={chainIcons.device}>Endgerät direkt am Port</SectionTitle>
        <Switch
          size="small"
          checked={directDeviceOpen && !deviceBlockedBy}
          disabled={busy || !!deviceBlockedBy}
          onChange={(_, checked) => {
            setDirectDeviceOpen(checked);
            resetDeviceFields();
            setError(undefined);
          }}
          slotProps={{
            input: {
              'aria-label': 'Felder für ein direkt angeschlossenes Endgerät anzeigen',
              'aria-controls': directDeviceFieldsId,
              'aria-describedby': directDeviceHintId,
            },
          }}
        />
      </Box>
      <Typography id={directDeviceHintId} variant="caption" sx={{ color: 'text.secondary' }}>
        {deviceBlockedBy === 'Patchfeld'
          ? 'Direktanschluss nach Trennen des Patchfelds verfügbar.'
          : deviceBlockedBy === 'Uplink'
            ? 'Für einen Direktanschluss zuerst den Uplink trennen.'
            : port.device
              ? 'Endgerät verbunden. Trennen erfolgt über „Trennen“.'
              : directDeviceOpen
                ? 'Vorhandenes Endgerät auswählen oder neu anlegen.'
                : 'Zum direkten Anschluss einschalten.'}
      </Typography>
      {port.device ? (
        <Connected
          icon={chainIcons.device}
          disabled={busy}
          label="Endgerät trennen"
          onDisconnect={() => linkDevice.mutate({ devId: port.device!.id, portId: null })}
        >
          <EntityLink to={`/devices/${port.device.id}`}>{port.device.name}</EntityLink>
          {port.device.ipAddress ? ` · ${port.device.ipAddress}` : ''}
        </Connected>
      ) : null}
      <Box id={directDeviceFieldsId} hidden={!directDeviceOpen || !!deviceBlockedBy || !!port.device}>
        {createDeviceOpen ? (
          <Stack
            spacing={1.5}
            component="form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!busy) createDevice.mutate();
            }}
          >
            <TextField
              size="small"
              label="Name"
              required
              value={deviceName}
              disabled={busy}
              onChange={(event) => setDeviceName(event.target.value)}
              slotProps={{ htmlInput: { maxLength: 100 } }}
            />
            <TextField
              size="small"
              select
              label="Gerätetyp"
              required
              value={deviceType}
              disabled={busy}
              onChange={(event) => setDeviceType(event.target.value as DeviceType)}
            >
              {DEVICE_TYPES.map((type) => (
                <MenuItem key={type.value} value={type.value}>
                  {type.label}
                </MenuItem>
              ))}
            </TextField>
            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, justifyContent: 'space-between' }}>
              <Button
                size="small"
                disabled={busy}
                onClick={() => {
                  setCreateDeviceOpen(false);
                  setError(undefined);
                }}
              >
                Zurück zur Auswahl
              </Button>
              <Button
                size="small"
                variant="contained"
                type="submit"
                disabled={busy || !deviceName.trim() || deviceType === ''}
              >
                Anlegen und verbinden
              </Button>
            </Stack>
          </Stack>
        ) : (
          <Stack spacing={1.5}>
            {/* Geräte an einer Datendose sind bereits strukturiert verbunden und stehen für den Direktanschluss nicht zur Verfügung. */}
            <LazyField list="devices" onActivate={activate}>
              <EntitySelect
                label="Endgerät auswählen"
                required
                disabled={busy}
                value={selectedDeviceId}
                onChange={setDeviceId}
                placeholder="suchen …"
                options={deviceOptions}
              />
            </LazyField>
            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, justifyContent: 'space-between' }}>
              <Button
                size="small"
                startIcon={<AddIcon />}
                disabled={busy}
                onClick={() => {
                  setCreateDeviceOpen(true);
                  setDeviceId('');
                  setError(undefined);
                }}
              >
                Neues Endgerät
              </Button>
              <Button
                size="small"
                variant="contained"
                disabled={busy || selectedDeviceId === '' || !!deviceBlockedBy || !directDeviceOpen}
                onClick={() => linkDevice.mutate({ devId: Number(selectedDeviceId), portId: port.id })}
              >
                Verbinden
              </Button>
            </Stack>
          </Stack>
        )}
      </Box>

      <Divider />

      {/* --- Direkte Port-Verbindung (Uplink) ---------------------------- */}
      <SectionTitle icon={chainIcons.uplink}>Direkte Port-Verbindung (Uplink)</SectionTitle>
      {port.linkedPort ? (
        <Connected
          icon={chainIcons.uplink}
          disabled={busy}
          label="Uplink trennen"
          onDisconnect={() => linkDirect.mutate(null)}
        >
          {port.linkedPort.switch ? (
            <EntityLink to={`/switches/${port.linkedPort.switch.id}?port=${port.linkedPort.id}`}>
              {port.linkedPort.switch.hostname}
            </EntityLink>
          ) : (
            'Switch'
          )}
          {' · '}
          {port.linkedPort.name}
          {isDiscovered(port.linkDiscoverySource) ? ' (automatisch erkannt)' : ''}
        </Connected>
      ) : directBlocked ? (
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
          }}
        >
          Für eine direkte Port-Verbindung zuerst Patchfeld bzw. Endgerät trennen.
        </Typography>
      ) : (
        <>
          <LazyField list="switches" onActivate={activate}>
            <EntitySelect
              label="Netzwerkgeräte"
              value={targetSwitchId}
              onChange={(sid) => {
                setTargetSwitchId(sid);
                setTargetPortId('');
              }}
              placeholder="suchen …"
              options={directTargetSwitches}
            />
          </LazyField>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box sx={{ flex: 1 }}>
              <EntitySelect
                label="Gegen-Port"
                disabled={targetSwitchId === ''}
                value={targetPortId}
                onChange={setTargetPortId}
                options={directTargetPorts}
              />
            </Box>
            <Button
              size="small"
              variant="contained"
              disabled={busy || targetPortId === ''}
              onClick={() => linkDirect.mutate(Number(targetPortId))}
            >
              Verbinden
            </Button>
          </Box>
        </>
      )}
    </Stack>
  );
}
