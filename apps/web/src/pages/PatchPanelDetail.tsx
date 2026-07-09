import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, Card, CardContent, Chip, Divider, Drawer, FormControlLabel, IconButton,
  LinearProgress, Stack, Switch, TextField, Tooltip, Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import PrintIcon from '@mui/icons-material/Print';
import { api } from '../api/client';
import { portStatusColor, portStatusLabel } from '../theme';
import { useRole } from '../lib/useRole';
import { errorMessage } from '../lib/format';
import { ConnectionChain, type ChainStep } from '../components/ConnectionChain';
import { EntitySelect } from '../components/EntitySelect';
import type { Outlet, PatchPanel, PatchPanelPort } from '../types';

// Eine Patchfeld-Port-Seite ist belegt, wenn ein Switch-Port (vordere Seite) bzw.
// eine Datendose ODER eine Patchfeld-Strecke (hintere Seite) hängt.
function portColor(p: PatchPanelPort): string {
  const front = !!p.switchPort;
  const back = !!p.outlet || !!p.linkedPanelPort;
  if (front && back) return '#2e7d32'; // durchgängig verbunden
  if (front || back) return '#ed6c02'; // nur eine Seite
  return '#757575'; // frei
}

function PortCell({ port, fiber, onClick }: { port: PatchPanelPort; fiber: boolean; onClick: () => void }) {
  // Fremdnutzung: nur die Fremdfarbe zaehlt, die Kachel wird grau schraffiert.
  const foreign = !!port.foreignUse;
  const foreignColor = port.color || '#d32f2f';
  const tooltip = (
    <Box sx={{ p: 0.5 }}>
      <Typography variant="subtitle2">Port {port.number}</Typography>
      {foreign && <Typography variant="caption" display="block">⚠️ Fremdnutzung</Typography>}
      <Typography variant="caption" display="block">
        Switch: {port.switchPort ? `${port.switchPort.switch?.hostname ?? ''} ${port.switchPort.name}` : '-'}
      </Typography>
      <Typography variant="caption" display="block">Dose: {port.outlet?.label ?? '-'}</Typography>
      {port.linkedPanelPort && (
        <Typography variant="caption" display="block">
          Strecke: {port.linkedPanelPort.patchPanel?.name ?? '?'} · Port {port.linkedPanelPort.number}
        </Typography>
      )}
      {port.note && <Typography variant="caption" display="block">📝 {port.note}</Typography>}
    </Box>
  );
  return (
    <Tooltip title={tooltip} arrow>
      <Box
        onClick={onClick}
        sx={{
          position: 'relative',
          // Glasfaser-Ports rund (LC-Kupplung), Kupfer-Ports eckig (RJ45).
          width: 38, height: 38, borderRadius: fiber ? '50%' : 1,
          // Touch-Geräte (Tablet): größere Kacheln für treffsichere Taps (Apple-Richtwert 44px).
          '@media (pointer: coarse)': { width: 44, height: 44 },
          // Fremdnutzung: Fremdfarbe als Grundton, sonst die Belegungsfarbe.
          bgcolor: foreign ? foreignColor : portColor(port), color: '#fff', cursor: 'pointer',
          // Graue Schraffur ueber der Fremdfarbe.
          backgroundImage: foreign
            ? 'repeating-linear-gradient(45deg, rgba(110,110,110,0.65) 0 4px, transparent 4px 8px)'
            : undefined,
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 600,
          // Markierungsfarbe als auffälliger Ring; sonst dezenter Standard-Rand.
          border: foreign
            ? `2px solid ${foreignColor}`
            : port.color ? `3px solid ${port.color}` : '2px solid rgba(255,255,255,0.15)',
          transition: 'transform .1s',
          '&:hover': { transform: 'scale(1.12)', boxShadow: 3 },
        }}
      >
        {port.number}
        {/* Notiz-Indikator (ohne dass die Belegungsfarbe verloren geht). */}
        {port.note && (
          <Box sx={{ position: 'absolute', top: 1, right: 2, fontSize: 9, lineHeight: 1 }}>•</Box>
        )}
      </Box>
    </Tooltip>
  );
}

export function PatchPanelDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { canWrite: canEdit } = useRole();
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const { data: panel, isLoading } = useQuery({
    queryKey: ['patchpanel', id],
    queryFn: async () => (await api.get<PatchPanel>(`/patchpanels/${id}`)).data,
  });

  if (isLoading || !panel) return <LinearProgress />;

  const ports = panel.ports ?? [];
  const selected = ports.find((p) => p.id === selectedId) ?? null;
  const fiber = panel.medium === 'FIBER';

  return (
    <Box>
      <Stack direction="row" alignItems="center" spacing={1.5} sx={{ mb: 0.5 }}>
        <Typography variant="h5">{panel.name}</Typography>
        <Chip size="small" variant="outlined" color={fiber ? 'info' : 'default'}
          label={fiber ? 'Glasfaser' : 'Kupfer'} />
        <Box sx={{ flex: 1 }} />
        <Button size="small" startIcon={<PrintIcon />} sx={{ displayPrint: 'none' }}
          onClick={() => window.print()}>
          Drucken
        </Button>
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {panel.portCount} Ports{panel.rack?.name ? ` · Rack ${panel.rack.name}` : ''}
        {panel.rackPosition ? ` · Position ${panel.rackPosition}` : ''}
      </Typography>
      {panel.description && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2, maxWidth: 900 }}>
          {panel.description}
        </Typography>
      )}

      <Card sx={{ mb: 2 }}>
        <CardContent>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.7, p: 1, bgcolor: '#1b1f27', borderRadius: 2 }}>
            {ports.map((p) => <PortCell key={p.id} port={p} fiber={fiber} onClick={() => setSelectedId(p.id)} />)}
          </Box>
          <Stack direction="row" spacing={1} sx={{ mt: 2, flexWrap: 'wrap', rowGap: 1 }}>
            <LegendChip color="#2e7d32" label="durchgehend verbunden" />
            <LegendChip color="#ed6c02" label="nur eine Seite" />
            <LegendChip color="#757575" label="frei" />
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <Box sx={{ width: 14, height: 14, borderRadius: 0.5, border: '3px solid #d32f2f' }} />
              <Typography variant="caption" color="text.secondary">farbig = Markierung (z.B. Fremdstruktur)</Typography>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <Box sx={{
                width: 14, height: 14, borderRadius: 0.5, bgcolor: '#d32f2f',
                backgroundImage: 'repeating-linear-gradient(45deg, rgba(110,110,110,0.65) 0 3px, transparent 3px 6px)',
              }} />
              <Typography variant="caption" color="text.secondary">schraffiert = Fremdnutzung</Typography>
            </Box>
          </Stack>
        </CardContent>
      </Card>

      <Drawer anchor="right" open={!!selected} onClose={() => setSelectedId(null)}>
        <Box sx={{ width: 420, p: 3, height: '100%', overflowY: 'auto', boxSizing: 'border-box' }}>
          {selected && (
            <PortPanel
              key={selected.id}
              panelName={panel.name}
              panelId={panel.id}
              port={selected}
              canEdit={canEdit}
              onClose={() => setSelectedId(null)}
              navigate={navigate}
              onChanged={() => qc.invalidateQueries({ queryKey: ['patchpanel', id] })}
            />
          )}
        </Box>
      </Drawer>
    </Box>
  );
}

function LegendChip({ color, label }: { color: string; label: string }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      <Box sx={{ width: 14, height: 14, borderRadius: 0.5, bgcolor: color }} />
      <Typography variant="caption" color="text.secondary">{label}</Typography>
    </Box>
  );
}

function PortPanel({
  panelName, panelId, port, canEdit, onClose, navigate, onChanged,
}: {
  panelName: string;
  panelId: number;
  port: PatchPanelPort;
  canEdit: boolean;
  onClose: () => void;
  navigate: (p: string) => void;
  onChanged: () => void;
}) {
  const [outletId, setOutletId] = useState<number | ''>('');
  const [error, setError] = useState<string>();
  // Markierung/Notiz (vorbelegt aus dem Port; Komponente wird je Port neu gemountet).
  const [note, setNote] = useState(port.note ?? '');
  const [color, setColor] = useState(port.color ?? '');
  const [foreignUse, setForeignUse] = useState(!!port.foreignUse);
  // Ziel der Patchfeld<->Patchfeld-Strecke (LWL).
  const [targetPanelId, setTargetPanelId] = useState<number | ''>('');
  const [targetPortId, setTargetPortId] = useState<number | ''>('');

  const { data: outlets } = useQuery({
    queryKey: ['outlets'],
    queryFn: async () => (await api.get<Outlet[]>('/outlets')).data,
    enabled: canEdit,
  });
  // Alle Patchfelder für die Strecken-Auswahl (Ziel-Patchfeld).
  const { data: panels } = useQuery({
    queryKey: ['patchpanels'],
    queryFn: async () => (await api.get<PatchPanel[]>('/patchpanels')).data,
    enabled: canEdit,
  });
  // Standort des aktuellen Patchfelds (aus der Liste abgeleitet – der Einzelabruf
  // lädt die Raum-/Standort-Kette nicht mit).
  const currentPanel = panels?.find((p) => p.id === panelId);
  const currentSiteId = currentPanel?.rack?.room?.floor?.building?.site?.id;
  const outletOptions = (outlets ?? [])
    // Bereits einem Patchfeld-Port zugeordnete Dosen ausblenden (1:1).
    .filter((o) => !o.patchPanelPort)
    // Nur Datendosen am Standort des Patchfelds anbieten (sofern bekannt).
    .filter((o) => currentPanel != null && (currentSiteId == null || o.room?.floor?.building?.site?.id === currentSiteId))
    .map((o) => ({ id: o.id, label: o.label, group: o.room?.name ?? 'Ohne Raum' }));
  // Ports des gewählten Ziel-Patchfelds (zur Port-Auswahl).
  const { data: targetPanel } = useQuery({
    queryKey: ['patchpanel', String(targetPanelId)],
    queryFn: async () => (await api.get<PatchPanel>(`/patchpanels/${targetPanelId}`)).data,
    enabled: canEdit && targetPanelId !== '',
  });

  const linkOutlet = useMutation({
    mutationFn: async (outlet: number | null) =>
      (await api.patch(`/patchpanels/ports/${port.id}/link`, { outletId: outlet })).data,
    onSuccess: () => { setOutletId(''); setError(undefined); onChanged(); },
    onError: (e) => setError(errorMessage(e)),
  });

  const linkPanel = useMutation({
    mutationFn: async (target: number | null) =>
      (await api.patch(`/patchpanels/ports/${port.id}/panel-link`, { targetPortId: target })).data,
    onSuccess: () => { setTargetPanelId(''); setTargetPortId(''); setError(undefined); onChanged(); },
    onError: (e) => setError(errorMessage(e)),
  });

  const saveMark = useMutation({
    mutationFn: async (body: { note: string | null; color: string | null; foreignUse: boolean }) =>
      (await api.patch(`/patchpanels/ports/${port.id}`, body)).data,
    onSuccess: () => { setError(undefined); onChanged(); },
    onError: (e) => setError(errorMessage(e)),
  });
  const markDirty =
    (note ?? '') !== (port.note ?? '') ||
    (color ?? '') !== (port.color ?? '') ||
    foreignUse !== !!port.foreignUse;

  // Verbindungskette: Switch-Port -> Patchfeld-Port -> Dose -> Gerät
  const chain: ChainStep[] = [];
  const sp = port.switchPort;
  if (sp) {
    chain.push({
      icon: '🔌',
      label: 'Switch-Port',
      value: `${sp.switch?.hostname ?? ''} ${sp.name}`,
      sub: `${portStatusLabel[sp.status]}${sp.vlan ? ` · VLAN ${sp.vlan.vlanId} ${sp.vlan.name}` : ''}`,
      color: portStatusColor[sp.status],
      onClick: sp.switch ? () => navigate(`/switches/${sp.switch!.id}`) : undefined,
    });
  }
  chain.push({ icon: '🟰', label: 'Patchfeld', value: `${panelName} · Port ${port.number}` });
  const lp = port.linkedPanelPort;
  if (lp) {
    chain.push({
      icon: '🧵', label: 'Strecke (Patchfeld)',
      value: `${lp.patchPanel?.name ?? '?'} · Port ${lp.number}`,
      sub: lp.patchPanel?.medium === 'FIBER' ? 'Glasfaser' : undefined,
      onClick: lp.patchPanel ? () => navigate(`/patchpanels/${lp.patchPanel!.id}`) : undefined,
    });
  }
  const outlet = port.outlet;
  if (outlet) {
    chain.push({ icon: '🔲', label: 'Datendose', value: outlet.label, sub: outlet.room?.name, onClick: () => navigate(`/outlets/${outlet.id}`) });
    const device = outlet.devices?.[0];
    if (device) {
      chain.push({ icon: '💻', label: 'Endgerät', value: device.name, sub: device.ipAddress ?? undefined, onClick: () => navigate(`/devices/${device.id}`) });
    }
  }

  return (
    <>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 2 }}>
        <Box>
          <Typography variant="overline" color="text.secondary" sx={{ display: 'block', lineHeight: 1.2 }}>
            {panelName}
          </Typography>
          <Typography variant="h6">Port {port.number}</Typography>
        </Box>
        <IconButton onClick={onClose}><CloseIcon /></IconButton>
      </Box>

      {/* Für Nur-Lese-Rollen: Markierung/Notiz anzeigen (Editoren sehen die Felder unten).
          Auf Touch-Geräten der Ersatz für den Hover-Tooltip der Port-Kachel. */}
      {!canEdit && (port.foreignUse || port.note) && (
        <Stack spacing={1} sx={{ mb: 2 }}>
          {port.foreignUse && (
            <Alert severity="warning" icon={false}>⚠️ Fremdnutzung – Port gehört zu einer fremden Struktur.</Alert>
          )}
          {port.note && (
            <Typography variant="body2" color="text.secondary">📝 {port.note}</Typography>
          )}
        </Stack>
      )}

      {canEdit && (
        <Stack spacing={1.5} sx={{ mb: 3 }}>
          <Typography variant="subtitle2">Datendose</Typography>
          {error && <Alert severity="error" onClose={() => setError(undefined)}>{error}</Alert>}
          {port.outlet ? (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography variant="body2" sx={{ flex: 1 }}>🔲 {port.outlet.label}</Typography>
              <Button size="small" color="error" startIcon={<LinkOffIcon />} disabled={linkOutlet.isPending}
                onClick={() => linkOutlet.mutate(null)}>
                Trennen
              </Button>
            </Box>
          ) : (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Box sx={{ flex: 1 }}>
                <EntitySelect
                  label="Datendose"
                  value={outletId}
                  onChange={setOutletId}
                  placeholder="suchen…"
                  options={outletOptions}
                />
              </Box>
              <Button size="small" variant="contained" disabled={linkOutlet.isPending || outletId === ''}
                onClick={() => linkOutlet.mutate(Number(outletId))}>
                Verbinden
              </Button>
            </Box>
          )}
        </Stack>
      )}

      {canEdit && (
        <Stack spacing={1.5} sx={{ mb: 3 }}>
          <Divider />
          <Typography variant="subtitle2">Strecke zu Patchfeld-Port</Typography>
          <Typography variant="caption" color="text.secondary">
            Physische Verbindung zu einem anderen Patchfeld-Port (z.B. Glasfaser-/LWL-Strecke Gebäude A → B).
          </Typography>
          {port.linkedPanelPort ? (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography variant="body2" sx={{ flex: 1 }}>
                🧵 {port.linkedPanelPort.patchPanel?.name ?? '?'} · Port {port.linkedPanelPort.number}
              </Typography>
              <Button size="small" color="error" startIcon={<LinkOffIcon />} disabled={linkPanel.isPending}
                onClick={() => linkPanel.mutate(null)}>
                Trennen
              </Button>
            </Box>
          ) : (
            <>
              <EntitySelect
                label="Ziel-Patchfeld"
                value={targetPanelId}
                onChange={(id) => { setTargetPanelId(id); setTargetPortId(''); }}
                placeholder="suchen…"
                options={(panels ?? [])
                  // Nur Patchfelder am selben Standort (sofern bekannt).
                  .filter((pp) => currentSiteId == null || pp.rack?.room?.floor?.building?.site?.id === currentSiteId)
                  .map((pp) => ({
                    id: pp.id, label: pp.name, sub: pp.medium === 'FIBER' ? 'Glasfaser' : 'Kupfer',
                  }))}
              />
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Box sx={{ flex: 1 }}>
                  <EntitySelect
                    label="Ziel-Port"
                    disabled={targetPanelId === ''}
                    value={targetPortId}
                    onChange={setTargetPortId}
                    options={(targetPanel?.ports ?? [])
                      .filter((tp) => tp.id !== port.id)
                      .map((tp) => ({
                        id: tp.id, label: `Port ${tp.number}`,
                        sub: tp.linkedPanelPort ? 'belegt' : undefined, disabled: !!tp.linkedPanelPort,
                      }))}
                  />
                </Box>
                <Button size="small" variant="contained" disabled={linkPanel.isPending || targetPortId === ''}
                  onClick={() => linkPanel.mutate(Number(targetPortId))}>
                  Verbinden
                </Button>
              </Box>
            </>
          )}
        </Stack>
      )}

      {canEdit && (
        <Stack spacing={1.5} sx={{ mb: 3 }}>
          <Divider />
          <Typography variant="subtitle2">Markierung / Notiz</Typography>
          <Typography variant="caption" color="text.secondary">
            z.B. um Ports zu kennzeichnen, die in eine fremde Struktur gehen.
          </Typography>
          <FormControlLabel
            control={<Switch color="warning" checked={foreignUse} onChange={(e) => setForeignUse(e.target.checked)} />}
            label="Fremdnutzung (nur Fremdfarbe + Schraffur anzeigen)"
          />
          <TextField
            label="Notiz" value={note} size="small" fullWidth multiline minRows={2}
            onChange={(e) => setNote(e.target.value)}
          />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <TextField
              type="color" label={foreignUse ? 'Fremdfarbe' : 'Farbe'} size="small" sx={{ width: 80 }}
              value={color || '#d32f2f'}
              onChange={(e) => setColor(e.target.value)}
            />
            <Button size="small" disabled={!color} onClick={() => setColor('')}>Farbe entfernen</Button>
            <Box sx={{ flex: 1 }} />
            <Button
              size="small" variant="contained"
              disabled={!markDirty || saveMark.isPending}
              onClick={() => saveMark.mutate({ note: note.trim() || null, color: color || null, foreignUse })}
            >
              Speichern
            </Button>
          </Box>
        </Stack>
      )}

      <Typography variant="subtitle2" sx={{ mb: 1 }}>Verbindungskette</Typography>
      {chain.length > 1 ? (
        <ConnectionChain steps={chain} />
      ) : (
        <Alert severity="warning">Dieser Port ist nicht verbunden.</Alert>
      )}
    </>
  );
}
