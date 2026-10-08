import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, Checkbox, Divider, FormControlLabel, Stack, Typography } from '@mui/material';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import PlaylistAddIcon from '@mui/icons-material/PlaylistAdd';
import { api } from '../../api/client';
import { queryKeys, useDetail, useDevices, useOutlets, usePatchPanels, useSwitches } from '../../api/queries';
import { chainIcons, panelPortPath } from '../../lib/chain';
import { errorMessage } from '../../lib/format';
import { useCurrentTenant } from '../../store/tenant';
import { EntitySelect } from '../EntitySelect';
import { EntityLink } from '../EntityLink';
import type { PatchPanel, Port, SwitchModel } from '../../types';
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
    <Box onPointerEnter={() => onActivate(list)} onFocusCapture={() => onActivate(list)}>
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
 * Die vier Volllisten (Patchfelder, Datendosen, Geräte, Netzwerkknoten) werden NICHT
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
    devices: !port.device && !deviceBlockedBy,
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

  const linkDirect = useMutation({
    mutationFn: async (target: number | null) =>
      (await api.patch(`/ports/${port.id}/direct-link`, { targetPortId: target })).data,
    onSuccess: async () => {
      await invalidate();
      setTargetSwitchId('');
      setTargetPortId('');
      setError(undefined);
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const linkPanel = useMutation({
    mutationFn: async (patchPanelPortId: number | null) =>
      (await api.patch(`/ports/${port.id}`, { patchPanelPortId })).data,
    onSuccess: async () => {
      await invalidate();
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
      setDeviceId('');
      setError(undefined);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const busy = linkDirect.isPending || linkPanel.isPending || linkOutlet.isPending || linkDevice.isPending;

  // Freie Patchfeld-Ports des gewählten Patchfelds (ohne Switch-Port und ohne Strecke).
  const freePanelPorts = (panel?.ports ?? []).filter((p) => !p.switchPort && !p.linkedPanelPortId);
  const directTargetSwitches = (switches ?? [])
    .filter((s) => s.id !== sw.id)
    // Nur Netzwerkknoten am Standort des aktuellen Ports anbieten (sofern bekannt).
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
            label="Patchfeld trennen"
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
              <Connected
                icon={chainIcons.outlet}
                disabled={busy}
                label="Datendose trennen"
                onDisconnect={() => linkOutlet.mutate({ panelPortId: pp.id, outlet: null })}
              >
                Datendose <EntityLink to={`/outlets/${pp.outlet.id}`}>{pp.outlet.label}</EntityLink>
                {pp.outlet.room ? (
                  <>
                    {' '}
                    · <EntityLink to={`/rooms/${pp.outlet.room.id}`}>{pp.outlet.room.name}</EntityLink>
                  </>
                ) : (
                  ''
                )}
              </Connected>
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
            : 'Dieser Port ist direkt mit einem anderen Netzwerkknoten verbunden. Für eine Patchfeld-Verbindung zuerst den Uplink trennen.'}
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
      <SectionTitle icon={chainIcons.device}>Endgerät (direkt am Port)</SectionTitle>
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
      ) : deviceBlockedBy ? (
        <Alert severity="info" icon={false} sx={{ py: 0.5 }}>
          {deviceBlockedBy === 'Patchfeld'
            ? 'Dieser Port ist über ein Patchfeld verkabelt – Endgeräte werden dort an der Datendose angeschlossen. Ein direkter Anschluss ist erst nach dem Trennen des Patchfelds möglich.'
            : 'Dieser Port ist direkt mit einem anderen Netzwerkknoten verbunden. Für ein Endgerät zuerst den Uplink trennen.'}
        </Alert>
      ) : (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Box sx={{ flex: 1 }}>
            {/* Geräte an einer Datendose sind bereits strukturiert verbunden und stehen für den Direktanschluss nicht zur Verfügung. */}
            <LazyField list="devices" onActivate={activate}>
              <EntitySelect
                label="Gerät"
                value={deviceId}
                onChange={setDeviceId}
                placeholder="suchen …"
                options={(devices ?? [])
                  .filter((d) => d.outletId == null && (d.portId == null || d.portId === port.id))
                  .map((d) => ({
                    id: d.id,
                    label: d.name,
                    sub: d.ipAddress ?? undefined,
                    group: d.room?.name ?? 'Ohne Raum',
                  }))}
              />
            </LazyField>
          </Box>
          <Button
            size="small"
            variant="contained"
            disabled={busy || deviceId === ''}
            onClick={() => linkDevice.mutate({ devId: Number(deviceId), portId: port.id })}
          >
            Anschließen
          </Button>
        </Box>
      )}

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
          {port.linkDiscoverySource === 'LLDP' ? ' (automatisch erkannt)' : ''}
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
              label="Netzwerkknoten"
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
