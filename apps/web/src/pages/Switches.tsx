import { Fragment, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Box, Button, Card, CardActionArea, CardContent, Chip, Divider, Grid, IconButton, LinearProgress,
  MenuItem, Stack, TextField, Tooltip, Typography,
} from '@mui/material';
import RouterIcon from '@mui/icons-material/Router';
import LanIcon from '@mui/icons-material/Lan';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import NetworkPingIcon from '@mui/icons-material/NetworkPing';
import RemoveCircleOutlineIcon from '@mui/icons-material/RemoveCircleOutline';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import { api } from '../api/client';
import { useAuth } from '../store/auth';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { QrLabelsDialog, type QrLabel } from '../components/QrLabelsDialog';
import { LocationFilter, useSiteFilter } from '../components/LocationFilter';
import { errorMessage } from '../lib/format';
import { allGroupKeys, groupBySiteThenFloor, matchesSite } from '../lib/location';
import { useCollapse } from '../lib/useCollapse';
import type { NodeKind, Rack, ReachabilityResult, Site, SwitchModel } from '../types';

const switchLabel = (sw: SwitchModel): QrLabel => ({
  id: sw.id,
  title: sw.hostname,
  sub: [[sw.vendor, sw.model].filter(Boolean).join(' '), sw.managementIp].filter(Boolean).join(' · '),
  path: `/switches/${sw.id}`,
});

interface SwitchForm {
  kind: NodeKind;
  hostname: string;
  vendor: string;
  model: string;
  managementIp: string;
  serialNumber: string;
  firmware: string;
  siteId: string;
  rackId: string;
  rackPosition: string;
  rackUnits: string;
  portCount: string;
  wanPortCount: string;
  sfpPortCount: string;
  description: string;
}

const EMPTY: SwitchForm = {
  kind: 'SWITCH', hostname: '', vendor: '', model: '', managementIp: '', serialNumber: '', firmware: '',
  siteId: '', rackId: '', rackPosition: '', rackUnits: '1', portCount: '', wanPortCount: '1', sfpPortCount: '0',
  description: '',
};

// Auswählbare SD-RED-Modelle mit voreingestellter Port-Bestückung.
const RED_VENDOR = 'Sophos';
const RED_MODELS: Record<string, { lan: number; wan: number }> = {
  'SD-RED 20': { lan: 4, wan: 1 },
  'SD-RED 60': { lan: 4, wan: 2 },
};
const DEFAULT_RED_MODEL = 'SD-RED 20';

function toForm(sw: SwitchModel): SwitchForm {
  return {
    kind: sw.kind ?? 'SWITCH',
    hostname: sw.hostname,
    vendor: sw.vendor ?? '',
    model: sw.model ?? '',
    managementIp: sw.managementIp ?? '',
    serialNumber: sw.serialNumber ?? '',
    firmware: sw.firmware ?? '',
    // Standort aus dem zugeordneten Rack ableiten (Rack -> Raum -> Etage -> Gebäude -> Standort).
    siteId: sw.rack?.room?.floor?.building?.site?.id != null
      ? String(sw.rack.room.floor.building.site.id)
      : '',
    rackId: sw.rackId != null ? String(sw.rackId) : '',
    rackPosition: sw.rackPosition != null ? String(sw.rackPosition) : '',
    rackUnits: String(sw.rackUnits ?? 1),
    portCount: String(sw.portCount),
    // WAN-Ports werden nur beim Anlegen erzeugt; im Edit nicht relevant.
    wanPortCount: '1',
    // SFP-Anzahl aus den aktuell markierten Ports vorbelegen (Massen-Markierung im Edit).
    sfpPortCount: String(sw.sfpPortCount ?? 0),
    description: sw.description ?? '',
  };
}

export function Switches() {
  const navigate = useNavigate();
  const role = useAuth((s) => s.user?.role);
  const canWrite = role === 'ADMIN' || role === 'TECHNICIAN';
  const canDelete = role === 'ADMIN';
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['switches'],
    queryFn: async () => (await api.get<SwitchModel[]>('/switches')).data,
  });

  const { data: racks } = useQuery({
    queryKey: ['racks'],
    queryFn: async () => (await api.get<Rack[]>('/racks')).data,
    enabled: canWrite,
  });

  const { data: sites } = useQuery({
    queryKey: ['sites'],
    queryFn: async () => (await api.get<Site[]>('/sites')).data,
    enabled: canWrite,
  });

  const { siteId, setSiteId } = useSiteFilter('nv_filter_switches');

  const [editing, setEditing] = useState<{ id?: number } | null>(null);
  const [form, setForm] = useState<SwitchForm>(EMPTY);
  const [formError, setFormError] = useState<string>();
  const [toDelete, setToDelete] = useState<SwitchModel | null>(null);
  const [deleteError, setDeleteError] = useState<string>();
  const [qr, setQr] = useState<{ title: string; labels: QrLabel[] } | null>(null);
  // Im Anlegen-Dialog gewählte Vorlage (bestehender Switch, von dem kopiert wird).
  const [copyFromId, setCopyFromId] = useState('');
  // Ergebnis des Erreichbarkeits-Checks (TCP), je Switch-ID.
  const [reach, setReach] = useState<Record<number, ReachabilityResult>>({});
  // Klapp-Zustand der Standort-/Etagengruppen (standardmäßig alles offen).
  const { isOpen, toggle, allOpen, toggleAll } = useCollapse();

  const checkReach = useMutation({
    mutationFn: async () => (await api.get<ReachabilityResult[]>('/reachability/switches')).data,
    onSuccess: (results) => {
      setReach(Object.fromEntries(results.map((r) => [r.id, r])));
    },
  });

  // Erreichbarkeit beim ersten Laden der Switch-Liste automatisch prüfen.
  const autoChecked = useRef(false);
  useEffect(() => {
    if (!autoChecked.current && (data?.length ?? 0) > 0) {
      autoChecked.current = true;
      checkReach.mutate();
    }
  }, [data, checkReach]);

  // Der aktuell bearbeitete Switch (für Rack-Vergleich & „Aus Rack entfernen").
  const editingSwitch = editing?.id != null ? (data ?? []).find((s) => s.id === editing.id) : undefined;

  const openCreate = () => {
    setForm(EMPTY);
    setFormError(undefined);
    setCopyFromId('');
    setEditing({});
  };
  const openEdit = (sw: SwitchModel) => {
    setForm(toForm(sw));
    setFormError(undefined);
    setEditing({ id: sw.id });
  };

  // Daten eines bestehenden Switches übernehmen – außer Seriennummer, Management-IP,
  // den Rack-Feldern (Standort/Rack/Position) und der Beschreibung. Höhe und
  // Portanzahl bleiben erhalten (Hardware-Eigenschaften des Duplikats).
  const applyCopyFrom = (id: string) => {
    setCopyFromId(id);
    const src = (data ?? []).find((sw) => String(sw.id) === id);
    if (!src) return;
    setForm({
      ...toForm(src),
      serialNumber: '',
      managementIp: '',
      siteId: '',
      rackId: '',
      rackPosition: '',
      description: '',
    });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const num = (s: string) => (s.trim() === '' ? undefined : Number(s));
      // Leere optionale Textfelder als null senden, damit Löschen (z.B. der
      // Beschreibung) wirklich übernommen wird (undefined fällt aus dem JSON).
      const orNullStr = (s: string) => (s.trim() === '' ? null : s.trim());
      const orNullNum = (s: string) => (s.trim() === '' ? null : Number(s));
      const payload: Record<string, unknown> = {
        kind: form.kind,
        hostname: form.hostname.trim(),
        vendor: orNullStr(form.vendor),
        model: orNullStr(form.model),
        managementIp: orNullStr(form.managementIp),
        serialNumber: orNullStr(form.serialNumber),
        firmware: orNullStr(form.firmware),
        rackUnits: num(form.rackUnits),
        portCount: num(form.portCount),
        description: orNullStr(form.description),
      };
      if (editing?.id) {
        // Rack-Felder nur senden, wenn tatsächlich geändert – damit reine
        // Port-/Textänderungen nicht den „verbaut"-Schutz auslösen.
        const newRackId = orNullNum(form.rackId);
        const newPos = orNullNum(form.rackPosition);
        if (newRackId !== (editingSwitch?.rackId ?? null)) payload.rackId = newRackId;
        if (newPos !== (editingSwitch?.rackPosition ?? null)) payload.rackPosition = newPos;
        // SFP-Massen-Markierung nur senden, wenn der Wert geändert wurde (sonst
        // würden manuell pro Port gesetzte SFP-Markierungen überschrieben).
        if (form.kind === 'SWITCH') {
          const newSfp = num(form.sfpPortCount) ?? 0;
          if (newSfp !== (editingSwitch?.sfpPortCount ?? 0)) payload.sfpPortCount = newSfp;
        }
        await api.patch(`/switches/${editing.id}`, payload);
      } else {
        payload.rackId = orNullNum(form.rackId);
        payload.rackPosition = orNullNum(form.rackPosition);
        // WAN-Port-Anzahl nur für die SD-RED relevant.
        if (form.kind === 'SD_RED') payload.wanPortCount = num(form.wanPortCount) ?? 1;
        // SFP-Port-Anzahl nur für den klassischen Switch relevant.
        if (form.kind === 'SWITCH') payload.sfpPortCount = num(form.sfpPortCount) ?? 0;
        await api.post('/switches', payload);
      }
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['switches'] });
      setEditing(null);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  // Switch vollständig aus dem Rack entnehmen (Rack + Position freigeben).
  const removeFromRack = useMutation({
    mutationFn: async (id: number) => { await api.post(`/switches/${id}/remove-from-rack`); },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['switches'] });
      setForm((f) => ({ ...f, siteId: '', rackId: '', rackPosition: '' }));
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/switches/${id}`);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['switches'] });
      setToDelete(null);
    },
    onError: (e) => setDeleteError(errorMessage(e)),
  });

  const handleSubmit = async () => {
    setFormError(undefined);
    if (!form.hostname.trim()) {
      setFormError('Hostname ist erforderlich.');
      return;
    }
    await saveMutation.mutateAsync();
  };

  if (isLoading) return <LinearProgress />;

  const groups = groupBySiteThenFloor((data ?? []).filter((sw) => matchesSite(sw.rack?.room, siteId)), (sw) => sw.rack?.room);
  const groupKeys = allGroupKeys(groups);

  // Racks des im Formular gewählten Standorts (erst nach Standortwahl auswählbar).
  const formRacks = form.siteId === ''
    ? []
    : (racks ?? []).filter((r) => r.room?.floor?.building?.site?.id === Number(form.siteId));

  return (
    <Box>
      <Stack direction="row" alignItems="center" spacing={2} sx={{ mb: 2 }}>
        <Typography variant="h5">Netzwerkknoten</Typography>
        <LocationFilter siteId={siteId} onChange={setSiteId} />
        <Box sx={{ flex: 1 }} />
        <Button startIcon={allOpen ? <UnfoldLessIcon /> : <UnfoldMoreIcon />} sx={{ mr: 1 }}
          disabled={groups.length === 0} onClick={() => toggleAll(groupKeys)}>
          {allOpen ? 'Alle einklappen' : 'Alle ausklappen'}
        </Button>
        <Button startIcon={<NetworkPingIcon />} sx={{ mr: 1 }} disabled={!data?.length || checkReach.isPending}
          onClick={() => checkReach.mutate()}>
          {checkReach.isPending ? 'Prüfe …' : 'Erreichbarkeit prüfen'}
        </Button>
        <Button startIcon={<QrCode2Icon />} sx={{ mr: 1 }} disabled={!data?.length}
          onClick={() => setQr({ title: 'QR-Etiketten – Netzwerkknoten', labels: (data ?? []).map(switchLabel) })}>
          Etiketten drucken
        </Button>
        {canWrite && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>
            Neuer Netzwerkknoten
          </Button>
        )}
      </Stack>
      <Grid container spacing={2}>
        {groups.length === 0 && (
          <Grid item xs={12}><Typography color="text.secondary">Keine Netzwerkknoten.</Typography></Grid>
        )}
        {groups.map((site) => (
          <Fragment key={site.key}>
            <Grid item xs={12}>
              <Typography
                variant="subtitle1"
                onClick={() => toggle(site.key)}
                sx={{ mt: 1, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 0.5, cursor: 'pointer', userSelect: 'none' }}
              >
                {isOpen(site.key) ? <ExpandMoreIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
                🏢 {site.siteName} ({site.count})
              </Typography>
              <Divider sx={{ mt: 0.5 }} />
            </Grid>
            {isOpen(site.key) && site.floors.map((f) => (
              <Fragment key={f.key}>
                <Grid item xs={12}>
                  <Typography
                    variant="subtitle2" color="text.secondary"
                    onClick={() => toggle(f.key)}
                    sx={{ pl: 2, display: 'flex', alignItems: 'center', gap: 0.5, cursor: 'pointer', userSelect: 'none' }}
                  >
                    {isOpen(f.key) ? <ExpandMoreIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
                    {f.label} ({f.items.length})
                  </Typography>
                </Grid>
                {isOpen(f.key) && f.items.map((sw) => (
          <Grid item xs={12} sm={6} md={4} key={sw.id}>
            <Card>
              <CardActionArea onClick={() => navigate(`/switches/${sw.id}`)}>
                <CardContent>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                    {sw.kind === 'SD_RED' ? <LanIcon color="secondary" /> : <RouterIcon color="primary" />}
                    <Typography variant="h6" sx={{ flex: 1 }}>{sw.hostname}</Typography>
                    {sw.kind === 'SD_RED' && <Chip size="small" color="secondary" label="SD-RED" />}
                  </Box>
                  <Typography variant="body2" color="text.secondary">
                    {sw.vendor} {sw.model}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {sw.managementIp}
                  </Typography>
                  <Box sx={{ mt: 1, display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                    <Chip size="small" label={`${sw._count?.ports ?? sw.portCount} Ports`} />
                    {sw.rack?.name && <Chip size="small" label={sw.rack.name} variant="outlined" />}
                    {sw.rack?.room?.name && <Chip size="small" label={sw.rack.room.name} variant="outlined" />}
                    {reach[sw.id] && (
                      <Chip
                        size="small"
                        color={reach[sw.id].reachable ? 'success' : 'error'}
                        label={reach[sw.id].reachable
                          ? `erreichbar${reach[sw.id].latencyMs != null ? ` (${reach[sw.id].latencyMs} ms)` : ''}`
                          : 'nicht erreichbar'}
                      />
                    )}
                  </Box>
                </CardContent>
              </CardActionArea>
              <Box sx={{ display: 'flex', justifyContent: 'flex-end', px: 1, pb: 1, gap: 0.25 }}>
                <Tooltip title="QR-Etikett">
                  <IconButton
                    size="small"
                    onClick={() => setQr({ title: `QR-Etikett – ${sw.hostname}`, labels: [switchLabel(sw)] })}
                  >
                    <QrCode2Icon fontSize="small" />
                  </IconButton>
                </Tooltip>
                {canWrite && (
                  <Tooltip title="Bearbeiten">
                    <IconButton size="small" onClick={() => openEdit(sw)}>
                      <EditIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
                {canDelete && (
                  <Tooltip title="Löschen">
                    <IconButton
                      size="small"
                      color="error"
                      onClick={() => { setDeleteError(undefined); setToDelete(sw); }}
                    >
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
              </Box>
            </Card>
          </Grid>
                ))}
              </Fragment>
            ))}
          </Fragment>
        ))}
      </Grid>

      <FormDialog
        open={editing !== null}
        title={editing?.id ? 'Netzwerkknoten bearbeiten' : 'Neuer Netzwerkknoten'}
        onSubmit={handleSubmit}
        onCancel={() => setEditing(null)}
        loading={saveMutation.isPending}
        error={formError}
      >
        <Stack spacing={2} sx={{ mt: 1 }}>
          {/* Typ zuerst – steuert, welche Felder darunter erscheinen. */}
          <TextField
            select
            label="Typ"
            value={form.kind}
            onChange={(e) => {
              const kind = e.target.value as NodeKind;
              if (kind === 'SD_RED') {
                const preset = RED_MODELS[DEFAULT_RED_MODEL];
                setForm((f) => ({
                  ...f,
                  kind,
                  vendor: RED_VENDOR,
                  model: DEFAULT_RED_MODEL,
                  // RED hat kein lokales Management / keine Firmware.
                  managementIp: '',
                  firmware: '',
                  // Ports nur beim Anlegen aus dem Modell vorbelegen.
                  portCount: editing?.id ? f.portCount : String(preset.lan),
                  wanPortCount: String(preset.wan),
                }));
              } else {
                setForm((f) => ({ ...f, kind }));
              }
            }}
            helperText={form.kind === 'SD_RED'
              ? 'Sophos SD-RED: wenige LAN-Ports + WAN-Uplink, kein lokales SNMP'
              : undefined}
            fullWidth
            autoFocus
          >
            <MenuItem value="SWITCH">Switch</MenuItem>
            <MenuItem value="SD_RED">Sophos SD-RED</MenuItem>
          </TextField>

          {/* „Von Switch kopieren" nur für echte Switche. */}
          {form.kind === 'SWITCH' && !editing?.id && (data?.length ?? 0) > 0 && (
            <TextField
              select
              label="Von Switch kopieren"
              value={copyFromId}
              onChange={(e) => applyCopyFrom(e.target.value)}
              helperText="Übernimmt alle Daten außer Seriennummer und Management-IP"
              fullWidth
            >
              <MenuItem value="">— leer beginnen —</MenuItem>
              {data?.map((sw) => (
                <MenuItem key={sw.id} value={String(sw.id)}>{sw.hostname}</MenuItem>
              ))}
            </TextField>
          )}

          <TextField
            label="Hostname"
            value={form.hostname}
            onChange={(e) => setForm((f) => ({ ...f, hostname: e.target.value }))}
            required
            fullWidth
          />

          {form.kind === 'SWITCH' ? (
            <>
              <Stack direction="row" spacing={2}>
                <TextField
                  label="Hersteller"
                  value={form.vendor}
                  onChange={(e) => setForm((f) => ({ ...f, vendor: e.target.value }))}
                  fullWidth
                />
                <TextField
                  label="Modell"
                  value={form.model}
                  onChange={(e) => setForm((f) => ({ ...f, model: e.target.value }))}
                  fullWidth
                />
              </Stack>
              <Stack direction="row" spacing={2}>
                <TextField
                  label="Management-IP"
                  value={form.managementIp}
                  onChange={(e) => setForm((f) => ({ ...f, managementIp: e.target.value }))}
                  fullWidth
                />
                <TextField
                  label="Firmware"
                  value={form.firmware}
                  onChange={(e) => setForm((f) => ({ ...f, firmware: e.target.value }))}
                  fullWidth
                />
              </Stack>
              <TextField
                label="Seriennummer"
                value={form.serialNumber}
                onChange={(e) => setForm((f) => ({ ...f, serialNumber: e.target.value }))}
                fullWidth
              />
              <Stack direction="row" spacing={2}>
                <TextField
                  label="Port-Anzahl"
                  type="number"
                  value={form.portCount}
                  onChange={(e) => setForm((f) => ({ ...f, portCount: e.target.value }))}
                  helperText={editing?.id
                    ? 'Erhöhen legt neue Ports an, Verringern entfernt nur freie Ports am Ende'
                    : 'Legt die Ports beim Anlegen an'}
                  fullWidth
                />
                {/* SFP-Ports: markiert die letzten N Ports als Glasfaser (auch nachträglich). */}
                <TextField
                  label="davon SFP-Ports"
                  type="number"
                  value={form.sfpPortCount}
                  onChange={(e) => setForm((f) => ({ ...f, sfpPortCount: e.target.value }))}
                  helperText={editing?.id ? 'setzt die letzten N Ports auf SFP' : 'die letzten N Ports als SFP'}
                  fullWidth
                />
              </Stack>
            </>
          ) : (
            <>
              <TextField
                select
                label="Modell"
                value={RED_MODELS[form.model] ? form.model : DEFAULT_RED_MODEL}
                onChange={(e) => {
                  const model = e.target.value;
                  const preset = RED_MODELS[model];
                  setForm((f) => ({
                    ...f,
                    model,
                    // Beim Anlegen die Port-Bestückung aus dem Modell übernehmen.
                    ...(editing?.id || !preset ? {} : {
                      portCount: String(preset.lan),
                      wanPortCount: String(preset.wan),
                    }),
                  }));
                }}
                fullWidth
              >
                {Object.keys(RED_MODELS).map((m) => (
                  <MenuItem key={m} value={m}>{m}</MenuItem>
                ))}
              </TextField>
              <TextField
                label="RED-ID"
                value={form.serialNumber}
                onChange={(e) => setForm((f) => ({ ...f, serialNumber: e.target.value }))}
                fullWidth
              />
              <Stack direction="row" spacing={2}>
                <TextField
                  label="LAN-Ports"
                  type="number"
                  value={form.portCount}
                  onChange={(e) => setForm((f) => ({ ...f, portCount: e.target.value }))}
                  helperText={editing?.id
                    ? 'Erhöhen legt neue Ports an, Verringern entfernt nur freie Ports am Ende'
                    : 'aus Modell vorbelegt'}
                  fullWidth
                />
                {/* WAN-/Uplink-Ports nur beim Anlegen. */}
                {!editing?.id && (
                  <TextField
                    label="WAN-Ports"
                    type="number"
                    value={form.wanPortCount}
                    onChange={(e) => setForm((f) => ({ ...f, wanPortCount: e.target.value }))}
                    helperText="aus Modell vorbelegt"
                    fullWidth
                  />
                )}
              </Stack>
            </>
          )}
          <TextField
            select
            label="Standort"
            value={form.siteId}
            // Standortwechsel setzt die Rack-Auswahl zurück (Racks sind standortgebunden).
            onChange={(e) => setForm((f) => ({ ...f, siteId: e.target.value, rackId: '' }))}
            fullWidth
          >
            <MenuItem value="">— keiner —</MenuItem>
            {sites?.map((s) => (
              <MenuItem key={s.id} value={String(s.id)}>{s.name}</MenuItem>
            ))}
          </TextField>
          <Stack direction="row" spacing={2}>
            <TextField
              select
              label="Rack"
              value={form.rackId}
              onChange={(e) => setForm((f) => ({ ...f, rackId: e.target.value }))}
              disabled={form.siteId === ''}
              helperText={form.siteId === '' ? 'Erst einen Standort wählen' : undefined}
              fullWidth
            >
              <MenuItem value="">— keines —</MenuItem>
              {formRacks.map((r) => (
                <MenuItem key={r.id} value={String(r.id)}>
                  {r.name}{r.room?.name ? ` · ${r.room.name}` : ''}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Position (HE)"
              type="number"
              value={form.rackPosition}
              onChange={(e) => setForm((f) => ({ ...f, rackPosition: e.target.value }))}
              fullWidth
            />
            <TextField
              label="Höhe (HE)"
              type="number"
              value={form.rackUnits}
              onChange={(e) => setForm((f) => ({ ...f, rackUnits: e.target.value }))}
              fullWidth
            />
          </Stack>
          {editingSwitch?.rackId != null && (
            <Box>
              <Button
                size="small"
                color="warning"
                startIcon={<RemoveCircleOutlineIcon />}
                disabled={removeFromRack.isPending}
                onClick={() => editing?.id && removeFromRack.mutate(editing.id)}
              >
                Aus Rack entfernen
              </Button>
            </Box>
          )}
          <TextField
            label="Beschreibung"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            multiline
            minRows={2}
            fullWidth
          />
        </Stack>
      </FormDialog>

      <ConfirmDialog
        open={toDelete !== null}
        title="Netzwerkknoten löschen"
        message={
          toDelete
            ? `Netzwerkknoten „${toDelete.hostname}" mit ${toDelete._count?.ports ?? toDelete.portCount} Ports wirklich löschen? ` +
              'Alle Ports und deren Verbindungen werden mit entfernt.'
            : ''
        }
        destructive
        confirmLabel="Löschen"
        loading={deleteMutation.isPending}
        error={deleteError}
        onConfirm={async () => { if (toDelete) await deleteMutation.mutateAsync(toDelete.id); }}
        onCancel={() => setToDelete(null)}
      />

      <QrLabelsDialog
        open={qr !== null}
        title={qr?.title ?? ''}
        labels={qr?.labels ?? []}
        onClose={() => setQr(null)}
      />
    </Box>
  );
}
