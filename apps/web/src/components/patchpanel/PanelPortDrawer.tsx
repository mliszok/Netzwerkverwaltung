import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Divider,
  Drawer,
  FormControlLabel,
  IconButton,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import LinkIcon from '@mui/icons-material/Link';
import { api } from '../../api/client';
import { queryKeys, useOutlets, usePatchPanels, useSwitches } from '../../api/queries';
import { errorMessage } from '../../lib/format';
import { chainFromPanelPort, panelPortPath, portPath } from '../../lib/chain';
import { toast } from '../../lib/toast';
import { patchPanelMediumLabel } from '../../lib/labels';
import { ConnectionChain } from '../ConnectionChain';
import { ConnectionStatusChip } from '../ConnectionStatus';
import { OutletOccupancy } from '../outlet/OutletOccupancy';
import { outletAtPanelPort } from '../../lib/outletOccupancy';
import { EntitySelect } from '../EntitySelect';
import { EntityLink } from '../EntityLink';
import { FOREIGN_DEFAULT_COLOR } from './PanelPortCell';
import type { PatchPanel, PatchPanelPort, Port } from '../../types';
import { ObjectResources } from '../ObjectResources';
import { requestLeave, useUnsavedChanges } from '../../lib/unsavedChanges';

/** Standort eines Objekts mit Rack (Switch/Patchfeld) – undefined, wenn unbekannt. */
const siteOfRack = (o: { rack?: { room?: { floor?: { building?: { site?: { id: number } } } } } | null }) =>
  o.rack?.room?.floor?.building?.site?.id;

/**
 * Seitenleiste zu einem Patchfeld-Port: Switch-Port verbinden/trennen (vordere
 * Seite), Datendose bzw. Strecke (hintere Seite – gegenseitig ausschließend),
 * Markierung/Notiz und die Verbindungskette. Breite responsiv (Vollbild < sm).
 */
export function PanelPortDrawer({
  panel,
  port,
  siteId,
  canEdit,
  onClose,
  onChanged,
}: {
  panel: PatchPanel;
  port: PatchPanelPort | null;
  /** Standort des Patchfelds (filtert Switches/Datendosen); undefined = alle. */
  siteId?: number;
  canEdit: boolean;
  onClose: () => void;
  /** Nach jeder Änderung (Aufrufer lädt das Patchfeld neu). */
  onChanged: () => void;
}) {
  return (
    <Drawer anchor="right" open={!!port} onClose={() => requestLeave(onClose)}>
      <Box
        sx={{
          width: { xs: '100vw', sm: 420 },
          maxWidth: '100vw',
          p: { xs: 2, sm: 3 },
          pb: 6,
          height: '100%',
          overflowY: 'auto',
          boxSizing: 'border-box',
        }}
      >
        {port && (
          <PortPanelContent
            key={port.id}
            panel={panel}
            port={port}
            siteId={siteId}
            canEdit={canEdit}
            onClose={() => requestLeave(onClose)}
            onChanged={onChanged}
          />
        )}
      </Box>
    </Drawer>
  );
}

function PortPanelContent({
  panel,
  port,
  siteId,
  canEdit,
  onClose,
  onChanged,
}: {
  panel: PatchPanel;
  port: PatchPanelPort;
  siteId?: number;
  canEdit: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const qc = useQueryClient();
  const [error, setError] = useState<string>();

  // Nach Verkabelungsänderungen alle betroffenen Caches auffrischen.
  const refreshAll = (switchIds: (number | undefined | null)[] = []) => {
    onChanged();
    void qc.invalidateQueries({ queryKey: queryKeys.patchpanels.all });
    void qc.invalidateQueries({ queryKey: queryKeys.outlets.all });
    void qc.invalidateQueries({ queryKey: queryKeys.switches.details });
    for (const id of switchIds) {
      if (id != null) void qc.invalidateQueries({ queryKey: queryKeys.ports.bySwitch(id) });
    }
  };

  const chain = useMemo(() => chainFromPanelPort(port, panel), [port, panel]);
  const hasLink = !!port.linkedPanelPort;
  const hasOutlet = !!port.outlet;

  return (
    <>
      <ObjectResources kind="panelport" objectId={port.id} />
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 2 }}>
        <Box>
          <Typography
            variant="overline"
            sx={{
              color: 'text.secondary',
              display: 'block',
              lineHeight: 1.2,
            }}
          >
            {panel.name}
          </Typography>
          <Typography variant="h6" component="h2">
            Port {port.number}
          </Typography>
        </Box>
        <IconButton onClick={onClose} aria-label="Schließen">
          <CloseIcon />
        </IconButton>
      </Box>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(undefined)}>
          {error}
        </Alert>
      )}
      {outletAtPanelPort(port) && <Box sx={{ mb: 1 }}><OutletOccupancy outlet={outletAtPanelPort(port)!} onlyShared /></Box>}
      {port.connectionStatus && <Stack spacing={0.75} sx={{ mb: 2 }}><ConnectionStatusChip status={port.connectionStatus} /><Typography variant="body2" color="text.secondary">{port.connectionStatus.reason}</Typography></Stack>}

      {/* Für die Rolle „Leser": Markierung/Notiz anzeigen (Editoren sehen die Felder unten).
          Auf Touch-Geräten der Ersatz für den Hover-Tooltip der Port-Kachel. */}
      {!canEdit && (port.foreignUse || port.note) && (
        <Stack spacing={1} sx={{ mb: 2 }}>
          {port.foreignUse && <Alert severity="warning">Fremdnutzung – Port gehört zu einer fremden Struktur.</Alert>}
          {port.note && (
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              Notiz: {port.note}
            </Typography>
          )}
        </Stack>
      )}

      {canEdit && (
        <>
          <SwitchPortSection key={panel.rackId ?? 'unassigned'} port={port} rackId={panel.rackId} onError={setError} onDone={refreshAll} />
          <Divider sx={{ my: 2 }} />
          <OutletSection port={port} siteId={siteId} disabled={hasLink} onError={setError} onDone={refreshAll} />
          <Divider sx={{ my: 2 }} />
          <PanelLinkSection port={port} siteId={siteId} disabled={hasOutlet} onError={setError} onDone={refreshAll} />
          <Divider sx={{ my: 2 }} />
          <MarkSection port={port} onError={setError} onDone={() => refreshAll()} />
          <Divider sx={{ my: 2 }} />
        </>
      )}

      <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
        Verbindungskette
      </Typography>
      {chain.length > 1 ? (
        <ConnectionChain steps={chain} />
      ) : (
        <Alert severity="info">Dieser Port ist noch nicht verbunden.</Alert>
      )}
    </>
  );
}

/** Belegungshinweis eines Switch-Ports für die Port-Auswahl (undefined = frei). */
function portBusyReason(p: Port): string | undefined {
  if (p.patchPanelPort)
    return `belegt: ${p.patchPanelPort.patchPanel?.name ?? 'Patchfeld'} Port ${p.patchPanelPort.number}`;
  if (p.device) return `belegt: Gerät ${p.device.name}`;
  if (p.linkedPort) return `Uplink zu ${p.linkedPort.switch?.hostname ?? 'Switch'}`;
  return undefined;
}

/** Vordere Seite: Switch-Port verbinden/trennen (PATCH /ports/:id { patchPanelPortId }). */
function SwitchPortSection({
  port,
  rackId,
  onError,
  onDone,
}: {
  port: PatchPanelPort;
  rackId?: number | null;
  onError: (m?: string) => void;
  onDone: (switchIds: (number | undefined | null)[]) => void;
}) {
  const [switchId, setSwitchId] = useState<number | ''>('');
  const [portId, setPortId] = useState<number | ''>('');

  const { data: switches } = useSwitches();
  const switchOptions = useMemo(
    () =>
      (switches ?? [])
        .filter((s) => rackId != null && s.rackId === rackId)
        .map((s) => ({
          id: s.id,
          label: s.hostname,
          sub: [s.rack?.name, s.rack?.room?.name].filter(Boolean).join(' · ') || undefined,
        })),
    [switches, rackId],
  );

  const { data: ports, isLoading: portsLoading } = useQuery({
    queryKey: queryKeys.ports.bySwitch(switchId),
    queryFn: async () => (await api.get<Port[]>('/ports', { params: { switchId } })).data,
    enabled: switchId !== '',
  });
  const portOptions = useMemo(
    () =>
      (ports ?? []).map((p) => {
        const busy = portBusyReason(p);
        return { id: p.id, label: p.name, sub: busy, disabled: !!busy };
      }),
    [ports],
  );

  const connect = useMutation({
    mutationFn: async (targetPortId: number) => {
      if (!switchOptions.some(s => s.id === switchId) || !portOptions.some(p => p.id === targetPortId && !p.disabled)) throw new Error('Bitte einen freien Port eines Netzwerkgerätes aus demselben Rack wählen.');
      return (await api.patch(`/ports/${targetPortId}`, { patchPanelPortId: port.id })).data;
    },
    onSuccess: () => {
      onError(undefined);
      toast.success(`Switch-Port mit Port ${port.number} verbunden.`);
      const sid = switchId === '' ? undefined : switchId;
      setSwitchId('');
      setPortId('');
      onDone([sid]);
    },
    onError: (e) => onError(errorMessage(e)),
  });
  const disconnect = useMutation({
    mutationFn: async (currentPortId: number) =>
      (await api.patch(`/ports/${currentPortId}`, { patchPanelPortId: null })).data,
    onSuccess: () => {
      onError(undefined);
      toast.success('Switch-Port getrennt.');
      onDone([port.switchPort?.switch?.id ?? port.switchPort?.switchId]);
    },
    onError: (e) => onError(errorMessage(e)),
  });

  const sp = port.switchPort;
  return (
    <Stack spacing={1.5}>
      <Typography variant="subtitle2" component="h3">
        Switch-Port
      </Typography>
      {sp ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant="body2" sx={{ flex: 1 }}>
            {sp.switch ? (
              <EntityLink to={portPath(sp.switch.id, sp.id)}>
                {sp.switch.hostname} {sp.name}
              </EntityLink>
            ) : (
              sp.name
            )}
          </Typography>
          <Button
            size="small"
            color="error"
            startIcon={<LinkOffIcon />}
            disabled={disconnect.isPending}
            onClick={() => disconnect.mutate(sp.id)}
          >
            Trennen
          </Button>
        </Box>
      ) : (
        <>
          <EntitySelect
            label="Switch"
            value={switchId}
            onChange={(id) => {
              setSwitchId(id);
              setPortId('');
            }}
            placeholder="Netzwerkgeräte suchen …"
            options={switchOptions}
            disabled={rackId == null}
          />
          <Typography variant="body2" color="text.secondary">{rackId == null ? 'Zuerst das Patchfeld einem Rack zuordnen.' : switchOptions.length ? 'Angezeigt werden nur Netzwerkgeräte aus demselben Rack.' : 'In diesem Rack sind keine Netzwerkgeräte vorhanden.'}</Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box sx={{ flex: 1 }}>
              <EntitySelect
                label={portsLoading ? 'Ports werden geladen …' : 'Freier Switch-Port'}
                disabled={switchId === '' || portsLoading}
                value={portId}
                onChange={setPortId}
                options={portOptions}
              />
            </Box>
            <Button
              size="small"
              variant="contained"
              startIcon={<LinkIcon />}
              disabled={connect.isPending || portId === ''}
              onClick={() => connect.mutate(Number(portId))}
            >
              Verbinden
            </Button>
          </Box>
        </>
      )}
    </Stack>
  );
}

/** Hintere Seite (a): Datendose verbinden/trennen – gesperrt, wenn eine Strecke gesetzt ist. */
function OutletSection({
  port,
  siteId,
  disabled,
  onError,
  onDone,
}: {
  port: PatchPanelPort;
  siteId?: number;
  disabled: boolean;
  onError: (m?: string) => void;
  onDone: () => void;
}) {
  const [outletId, setOutletId] = useState<number | ''>('');
  const [allSites, setAllSites] = useState(false);
  const { data: outlets } = useOutlets({ enabled: !disabled && !port.outlet });
  const outletOptions = useMemo(
    () =>
      (outlets ?? [])
        // Bereits einem Patchfeld-Port zugeordnete Dosen ausblenden (1:1).
        .filter((o) => !o.patchPanelPort)
        .filter((o) => allSites || siteId == null || o.room?.floor?.building?.site?.id === siteId)
        .map((o) => ({ id: o.id, label: o.label, group: o.room?.name ?? 'Ohne Raum' })),
    [outlets, allSites, siteId],
  );

  const link = useMutation({
    mutationFn: async (outlet: number | null) =>
      (await api.patch(`/patchpanels/ports/${port.id}/link`, { outletId: outlet })).data,
    onSuccess: (_, outlet) => {
      onError(undefined);
      setOutletId('');
      toast.success(outlet == null ? 'Datendose getrennt.' : `Datendose mit Port ${port.number} verbunden.`);
      onDone();
    },
    onError: (e) => onError(errorMessage(e)),
  });

  return (
    <Stack spacing={1.5}>
      <Typography variant="subtitle2" component="h3">
        Datendose
      </Typography>
      {disabled && (
        <Alert severity="info">
          Dieser Port führt über eine Strecke zu {port.linkedPanelPort?.patchPanel?.name ?? 'einem anderen Patchfeld'}{' '}
          (Port {port.linkedPanelPort?.number}). Eine Datendose wird dort am fernen Ende verbunden.
        </Alert>
      )}
      {!disabled &&
        (port.outlet ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="body2" sx={{ flex: 1 }}>
              <EntityLink to={`/outlets/${port.outlet.id}`}>{port.outlet.label}</EntityLink>
              {port.outlet.room?.name ? ` · ${port.outlet.room.name}` : ''}
            </Typography>
            <Button
              size="small"
              color="error"
              startIcon={<LinkOffIcon />}
              disabled={link.isPending}
              onClick={() => link.mutate(null)}
            >
              Trennen
            </Button>
          </Box>
        ) : (
          <>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Box sx={{ flex: 1 }}>
                <EntitySelect
                  label="Datendose"
                  value={outletId}
                  onChange={setOutletId}
                  placeholder="Datendose suchen …"
                  options={outletOptions}
                />
              </Box>
              <Button
                size="small"
                variant="contained"
                startIcon={<LinkIcon />}
                disabled={link.isPending || outletId === ''}
                onClick={() => link.mutate(Number(outletId))}
              >
                Verbinden
              </Button>
            </Box>
            {siteId != null && (
              <FormControlLabel
                control={<Checkbox size="small" checked={allSites} onChange={(e) => setAllSites(e.target.checked)} />}
                label={<Typography variant="body2">Datendosen aller Standorte anzeigen</Typography>}
              />
            )}
          </>
        ))}
    </Stack>
  );
}

/** Hintere Seite (b): Strecke zu einem anderen Patchfeld-Port – gesperrt, wenn eine Datendose hängt. */
function PanelLinkSection({
  port,
  siteId,
  disabled,
  onError,
  onDone,
}: {
  port: PatchPanelPort;
  siteId?: number;
  disabled: boolean;
  onError: (m?: string) => void;
  onDone: () => void;
}) {
  const [targetPanelId, setTargetPanelId] = useState<number | ''>('');
  const [targetPortId, setTargetPortId] = useState<number | ''>('');
  const [allSites, setAllSites] = useState(false);
  const { data: panels } = usePatchPanels({ enabled: !disabled && !port.linkedPanelPort });
  const panelOptions = useMemo(
    () =>
      (panels ?? [])
        .filter((pp) => allSites || siteId == null || siteOfRack(pp) === siteId)
        .map((pp) => ({
          id: pp.id,
          label: pp.name,
          sub: [patchPanelMediumLabel[pp.medium ?? 'COPPER'], pp.rack?.name].filter(Boolean).join(' · '),
        })),
    [panels, allSites, siteId],
  );
  const { data: targetPanel } = useQuery({
    queryKey: queryKeys.patchpanels.detail(targetPanelId),
    queryFn: async () => (await api.get<PatchPanel>(`/patchpanels/${targetPanelId}`)).data,
    enabled: targetPanelId !== '',
  });

  const link = useMutation({
    mutationFn: async (target: number | null) =>
      (await api.patch(`/patchpanels/ports/${port.id}/panel-link`, { targetPortId: target })).data,
    onSuccess: (_, target) => {
      onError(undefined);
      setTargetPanelId('');
      setTargetPortId('');
      toast.success(target == null ? 'Strecke getrennt.' : 'Strecke verbunden.');
      onDone();
    },
    onError: (e) => onError(errorMessage(e)),
  });

  const lp = port.linkedPanelPort;
  return (
    <Stack spacing={1.5}>
      <Typography variant="subtitle2" component="h3">
        Strecke zu Patchfeld-Port
      </Typography>
      <Typography
        variant="caption"
        sx={{
          color: 'text.secondary',
        }}
      >
        Physische Verbindung zu einem anderen Patchfeld-Port (z. B. Glasfaser-Strecke Gebäude A → B).
      </Typography>
      {disabled && (
        <Alert severity="info">
          An diesem Port hängt die Datendose „{port.outlet?.label}". Eine Strecke ist nur an Ports ohne Datendose
          möglich.
        </Alert>
      )}
      {!disabled &&
        (lp ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="body2" sx={{ flex: 1 }}>
              {lp.patchPanel ? (
                <EntityLink to={panelPortPath(lp.patchPanel.id, lp.number)}>
                  {lp.patchPanel.name} · Port {lp.number}
                </EntityLink>
              ) : (
                `Patchfeld · Port ${lp.number}`
              )}
            </Typography>
            <Button
              size="small"
              color="error"
              startIcon={<LinkOffIcon />}
              disabled={link.isPending}
              onClick={() => link.mutate(null)}
            >
              Trennen
            </Button>
          </Box>
        ) : (
          <>
            <EntitySelect
              label="Ziel-Patchfeld"
              value={targetPanelId}
              onChange={(id) => {
                setTargetPanelId(id);
                setTargetPortId('');
              }}
              placeholder="Patchfeld suchen …"
              options={panelOptions}
            />
            {siteId != null && (
              <FormControlLabel
                control={<Checkbox size="small" checked={allSites} onChange={(e) => setAllSites(e.target.checked)} />}
                label={<Typography variant="body2">Patchfelder aller Standorte anzeigen</Typography>}
              />
            )}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Box sx={{ flex: 1 }}>
                <EntitySelect
                  label="Ziel-Port"
                  disabled={targetPanelId === ''}
                  value={targetPortId}
                  onChange={setTargetPortId}
                  options={(targetPanel?.ports ?? [])
                    .filter((tp) => tp.id !== port.id)
                    .map((tp) => {
                      const busy = tp.linkedPanelPort
                        ? 'Strecke belegt'
                        : tp.outlet
                          ? `Datendose ${tp.outlet.label}`
                          : undefined;
                      return { id: tp.id, label: `Port ${tp.number}`, sub: busy, disabled: !!busy };
                    })}
                />
              </Box>
              <Button
                size="small"
                variant="contained"
                startIcon={<LinkIcon />}
                disabled={link.isPending || targetPortId === ''}
                onClick={() => link.mutate(Number(targetPortId))}
              >
                Verbinden
              </Button>
            </Box>
          </>
        ))}
    </Stack>
  );
}

/** Markierung (Farbe/Fremdnutzung) und Notiz des Ports. */
function MarkSection({
  port,
  onError,
  onDone,
}: {
  port: PatchPanelPort;
  onError: (m?: string) => void;
  onDone: () => void;
}) {
  const [note, setNote] = useState(port.note ?? '');
  const [color, setColor] = useState(port.color ?? '');
  const [foreignUse, setForeignUse] = useState(!!port.foreignUse);
  const save = useMutation({
    mutationFn: async (body: { note: string | null; color: string | null; foreignUse: boolean }) =>
      (await api.patch(`/patchpanels/ports/${port.id}`, body)).data,
    onSuccess: () => {
      onError(undefined);
      toast.success('Markierung gespeichert.');
      onDone();
    },
    onError: (e) => onError(errorMessage(e)),
  });
  const dirty = note !== (port.note ?? '') || color !== (port.color ?? '') || foreignUse !== !!port.foreignUse;
  useUnsavedChanges(dirty, `Patchfeld-Port ${port.number}: Markierung / Notiz`, () => save.mutateAsync({ note: note.trim() || null, color: color || null, foreignUse }).then(() => undefined));
  return (
    <Stack spacing={1.5}>
      <Typography variant="subtitle2" component="h3">
        Markierung / Notiz
      </Typography>
      <Typography
        variant="caption"
        sx={{
          color: 'text.secondary',
        }}
      >
        z. B. um Ports zu kennzeichnen, die in eine fremde Struktur gehen.
      </Typography>
      <FormControlLabel
        control={<Switch color="warning" checked={foreignUse} onChange={(e) => setForeignUse(e.target.checked)} />}
        label="Fremdnutzung (nur Fremdfarbe + Schraffur anzeigen)"
      />
      <TextField
        label="Notiz"
        value={note}
        size="small"
        fullWidth
        multiline
        minRows={2}
        onChange={(e) => setNote(e.target.value)}
      />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <TextField
          type="color"
          label={foreignUse ? 'Fremdfarbe' : 'Farbe'}
          size="small"
          sx={{ width: 80 }}
          value={color || FOREIGN_DEFAULT_COLOR}
          onChange={(e) => setColor(e.target.value)}
          slotProps={{
            htmlInput: { 'aria-label': foreignUse ? 'Fremdfarbe' : 'Markierungsfarbe' },
          }}
        />
        <Button size="small" disabled={!color} onClick={() => setColor('')}>
          Farbe entfernen
        </Button>
        <Box sx={{ flex: 1 }} />
        <Button
          size="small"
          variant="contained"
          disabled={!dirty || save.isPending}
          onClick={() => save.mutate({ note: note.trim() || null, color: color || null, foreignUse })}
        >
          Speichern
        </Button>
      </Box>
    </Stack>
  );
}
