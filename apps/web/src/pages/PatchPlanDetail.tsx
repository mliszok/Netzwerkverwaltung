import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, Card, CardContent, Chip, Divider, IconButton, LinearProgress, MenuItem,
  Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import { ScrollTable } from '../components/ScrollTable';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import DeleteIcon from '@mui/icons-material/Delete';
import AddIcon from '@mui/icons-material/Add';
import CheckIcon from '@mui/icons-material/Check';
import PublishIcon from '@mui/icons-material/Publish';
import UndoIcon from '@mui/icons-material/Undo';
import { api } from '../api/client';
import { useAuth } from '../store/auth';
import { errorMessage } from '../lib/format';
import { EntitySelect } from '../components/EntitySelect';
import { STATUS_META } from './PatchPlans';
import type { PatchPanel, PatchPlan, PatchPlanAction, Port, SwitchModel } from '../types';

export function PatchPlanDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const role = useAuth((s) => s.user?.role);
  const isAdmin = role === 'ADMIN';
  const canWrite = isAdmin || role === 'TECHNICIAN';
  const [error, setError] = useState<string>();

  const { data: plan, isLoading } = useQuery({
    queryKey: ['patchplan', id],
    queryFn: async () => (await api.get<PatchPlan>(`/patchplans/${id}`)).data,
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ['patchplan', id] });
  const action = useMutation({
    mutationFn: async (path: string) => (await api.post(`/patchplans/${id}/${path}`)).data,
    onSuccess: () => { setError(undefined); refresh(); },
    onError: (e) => setError(errorMessage(e)),
  });
  const removeItem = useMutation({
    mutationFn: async (itemId: number) => { await api.delete(`/patchplans/items/${itemId}`); },
    onSuccess: () => { setError(undefined); refresh(); },
    onError: (e) => setError(errorMessage(e)),
  });

  if (isLoading || !plan) return <LinearProgress />;

  const isDraft = plan.status === 'DRAFT';
  const isApproved = plan.status === 'APPROVED';

  return (
    <Box>
      <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5 }}>
        <Button startIcon={<ArrowBackIcon />} size="small" onClick={() => navigate('/patchplans')}>Patchplanung</Button>
        <Typography variant="h5">{plan.title}</Typography>
        <Chip size="small" label={STATUS_META[plan.status].label} color={STATUS_META[plan.status].color} />
      </Stack>
      {plan.description && <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{plan.description}</Typography>}

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(undefined)}>{error}</Alert>}

      {/* Statusfluss-Aktionen */}
      <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
        {isDraft && isAdmin && (
          <Button variant="contained" startIcon={<CheckIcon />} disabled={action.isPending || (plan.items?.length ?? 0) === 0}
            onClick={() => action.mutate('approve')}>
            Genehmigen
          </Button>
        )}
        {isApproved && canWrite && (
          <Button variant="contained" color="success" startIcon={<PublishIcon />} disabled={action.isPending}
            onClick={() => action.mutate('implement')}>
            Umsetzen
          </Button>
        )}
        {isApproved && isAdmin && (
          <Button startIcon={<UndoIcon />} disabled={action.isPending} onClick={() => action.mutate('reopen')}>
            Zurück zu Entwurf
          </Button>
        )}
      </Stack>

      <Card sx={{ mb: 2 }}>
        <CardContent>
          <Typography variant="subtitle1" sx={{ mb: 1 }}>Geplante Änderungen</Typography>
          {(plan.items?.length ?? 0) === 0 ? (
            <Typography variant="body2" color="text.secondary">Noch keine Positionen.</Typography>
          ) : (
            <ScrollTable size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Aktion</TableCell>
                  <TableCell>Switch-Port</TableCell>
                  <TableCell>Patchfeld-Port</TableCell>
                  <TableCell>Notiz</TableCell>
                  {isDraft && canWrite && <TableCell align="right" />}
                </TableRow>
              </TableHead>
              <TableBody>
                {plan.items?.map((it) => (
                  <TableRow key={it.id}>
                    <TableCell>
                      <Chip size="small" color={it.action === 'CONNECT' ? 'success' : 'warning'}
                        label={it.action === 'CONNECT' ? 'Verbinden' : 'Trennen'} />
                    </TableCell>
                    <TableCell>
                      {it.switchPort?.switch?.hostname ?? '?'} · {it.switchPort?.name ?? `#${it.switchPortId}`}
                    </TableCell>
                    <TableCell>
                      {it.patchPanelPort
                        ? `${it.patchPanelPort.patchPanel?.name ?? 'Patchfeld'} · Port ${it.patchPanelPort.number}`
                        : '-'}
                    </TableCell>
                    <TableCell>{it.note ?? ''}</TableCell>
                    {isDraft && canWrite && (
                      <TableCell align="right">
                        <Tooltip title="Position entfernen">
                          <IconButton size="small" color="error" disabled={removeItem.isPending}
                            onClick={() => removeItem.mutate(it.id)}>
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </ScrollTable>
          )}
        </CardContent>
      </Card>

      {isDraft && canWrite && <AddItemForm planId={Number(id)} onAdded={refresh} onError={setError} />}
    </Box>
  );
}

function AddItemForm({ planId, onAdded, onError }: { planId: number; onAdded: () => void; onError: (m: string) => void }) {
  const [action, setAction] = useState<PatchPlanAction>('CONNECT');
  const [switchId, setSwitchId] = useState('');
  const [switchPortId, setSwitchPortId] = useState('');
  const [panelId, setPanelId] = useState('');
  const [panelPortId, setPanelPortId] = useState('');
  const [note, setNote] = useState('');

  const { data: switches } = useQuery({
    queryKey: ['switches'],
    queryFn: async () => (await api.get<SwitchModel[]>('/switches')).data,
  });
  const { data: panels } = useQuery({
    queryKey: ['patchpanels'],
    queryFn: async () => (await api.get<PatchPanel[]>('/patchpanels')).data,
  });
  const { data: ports } = useQuery({
    queryKey: ['ports', switchId],
    queryFn: async () => (await api.get<Port[]>('/ports', { params: { switchId } })).data,
    enabled: switchId !== '',
  });
  const { data: panel } = useQuery({
    queryKey: ['patchpanel', panelId],
    queryFn: async () => (await api.get<PatchPanel>(`/patchpanels/${panelId}`)).data,
    enabled: panelId !== '',
  });

  const add = useMutation({
    mutationFn: async () => {
      await api.post(`/patchplans/${planId}/items`, {
        action,
        switchPortId: Number(switchPortId),
        patchPanelPortId: action === 'CONNECT' ? Number(panelPortId) : undefined,
        note: note.trim() || undefined,
      });
    },
    onSuccess: () => {
      setSwitchPortId(''); setPanelPortId(''); setNote('');
      onAdded();
    },
    onError: (e) => onError(errorMessage(e)),
  });

  const canAdd = switchPortId !== '' && (action === 'DISCONNECT' || panelPortId !== '');
  // Standort des gewählten Switches → Patchfeld-Auswahl darauf einschränken.
  const switchSiteId = switches?.find((s) => String(s.id) === switchId)?.rack?.room?.floor?.building?.site?.id;

  return (
    <Card>
      <CardContent>
        <Typography variant="subtitle1" sx={{ mb: 2 }}>Position hinzufügen</Typography>
        <Stack spacing={2}>
          <TextField select label="Aktion" value={action} size="small" sx={{ maxWidth: 240 }}
            onChange={(e) => setAction(e.target.value as PatchPlanAction)}>
            <MenuItem value="CONNECT">Verbinden</MenuItem>
            <MenuItem value="DISCONNECT">Trennen</MenuItem>
          </TextField>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <EntitySelect
              label="Switch"
              value={switchId === '' ? '' : Number(switchId)}
              onChange={(id) => { setSwitchId(id === '' ? '' : String(id)); setSwitchPortId(''); }}
              placeholder="suchen…"
              options={(switches ?? []).map((s) => ({ id: s.id, label: s.hostname }))}
            />
            <EntitySelect
              label="Switch-Port"
              disabled={switchId === ''}
              value={switchPortId === '' ? '' : Number(switchPortId)}
              onChange={(id) => setSwitchPortId(id === '' ? '' : String(id))}
              options={(ports ?? []).map((p) => ({ id: p.id, label: p.name }))}
            />
          </Stack>

          {action === 'CONNECT' && (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <EntitySelect
                label="Patchfeld"
                value={panelId === '' ? '' : Number(panelId)}
                onChange={(id) => { setPanelId(id === '' ? '' : String(id)); setPanelPortId(''); }}
                placeholder="suchen…"
                options={(panels ?? [])
                  .filter((p) => switchSiteId == null || p.rack?.room?.floor?.building?.site?.id === switchSiteId)
                  .map((p) => ({
                    id: p.id, label: p.name, sub: p.medium === 'FIBER' ? 'Glasfaser' : 'Kupfer',
                  }))}
              />
              <EntitySelect
                label="Patchfeld-Port"
                disabled={panelId === ''}
                value={panelPortId === '' ? '' : Number(panelPortId)}
                onChange={(id) => setPanelPortId(id === '' ? '' : String(id))}
                options={(panel?.ports ?? []).map((p) => ({ id: p.id, label: `Port ${p.number}` }))}
              />
            </Stack>
          )}

          <TextField label="Notiz (optional)" value={note} size="small" fullWidth
            onChange={(e) => setNote(e.target.value)} />

          <Divider />
          <Box>
            <Button variant="contained" startIcon={<AddIcon />} disabled={!canAdd || add.isPending}
              onClick={() => add.mutate()}>
              Hinzufügen
            </Button>
          </Box>
        </Stack>
      </CardContent>
    </Card>
  );
}
