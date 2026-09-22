import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link as RouterLink } from 'react-router-dom';
import { Alert, Link, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { api } from '../../api/client';
import { queryKeys, useDetail, usePatchPanels, usePatchPlans } from '../../api/queries';
import { errorMessage } from '../../lib/format';
import { toast } from '../../lib/toast';
import { FormDialog } from '../FormDialog';
import { EntitySelect } from '../EntitySelect';
import type { PatchPanel, PatchPlan, PatchPlanAction, Port, SwitchModel } from '../../types';

export interface PatchPlanAddDialogProps {
  open: boolean;
  onClose: () => void;
  port: Port;
  sw: SwitchModel;
}

/**
 * „In Patchplan aufnehmen": legt für den Switch-Port eine Position in einem
 * Entwurfs-Plan an (POST /patchplans/:id/items). CONNECT braucht einen
 * Ziel-Patchfeld-Port, DISCONNECT löst die bestehende Verbindung des Ports.
 */
export function PatchPlanAddDialog({ open, onClose, port, sw }: PatchPlanAddDialogProps) {
  const qc = useQueryClient();
  const plansQ = usePatchPlans({ enabled: open });
  const { data: panels } = usePatchPanels({ enabled: open });
  const [planId, setPlanId] = useState('');
  const [action, setAction] = useState<PatchPlanAction>('CONNECT');
  const [panelId, setPanelId] = useState<number | ''>('');
  const [ppPortId, setPpPortId] = useState<number | ''>('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string>();

  const { data: panel } = useDetail<PatchPanel>(queryKeys.patchpanels.detail(panelId), `/patchpanels/${panelId}`, {
    enabled: open && panelId !== '',
  });

  const drafts = useMemo(() => (plansQ.data ?? []).filter((p) => p.status === 'DRAFT'), [plansQ.data]);
  const siteId = sw.rack?.room?.floor?.building?.site?.id;

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Formular beim Öffnen zurücksetzen; der Dialog bleibt gemountet
    setAction(port.patchPanelPort ? 'DISCONNECT' : 'CONNECT');
    setPanelId('');
    setPpPortId('');
    setNote('');
    setError(undefined);
  }, [open, port.id, port.patchPanelPort]);

  // Einziger Entwurf → direkt vorwählen.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Formular beim Öffnen zurücksetzen; der Dialog bleibt gemountet
    if (open && drafts.length === 1) setPlanId(String(drafts[0].id));
  }, [open, drafts]);

  const add = useMutation({
    mutationFn: async () =>
      (
        await api.post<PatchPlan>(`/patchplans/${planId}/items`, {
          action,
          switchPortId: port.id,
          ...(action === 'CONNECT' && ppPortId !== '' ? { patchPanelPortId: Number(ppPortId) } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        })
      ).data,
    onSuccess: async (plan) => {
      await qc.invalidateQueries({ queryKey: queryKeys.patchplans.all });
      await qc.invalidateQueries({ queryKey: queryKeys.patchplans.detail(plan.id) });
      toast.success(`Position in Patchplan „${plan.title}" angelegt.`);
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const submit = async () => {
    setError(undefined);
    if (!planId) {
      setError('Bitte einen Patchplan (Entwurf) wählen.');
      return;
    }
    if (action === 'CONNECT' && ppPortId === '') {
      setError('Für eine Verbindung muss ein Patchfeld-Port gewählt werden.');
      return;
    }
    if (action === 'DISCONNECT' && !port.patchPanelPort) {
      setError('Dieser Port ist derzeit mit keinem Patchfeld verbunden – es gibt nichts zu trennen.');
      return;
    }
    try {
      await add.mutateAsync();
    } catch {
      /* Meldung steht in error */
    }
  };

  const freePanelPorts = (panel?.ports ?? []).filter((p) => !p.switchPort && !p.linkedPanelPortId);
  const pp = port.patchPanelPort;

  return (
    <FormDialog
      open={open}
      title={`In Patchplan aufnehmen – ${sw.hostname} ${port.name}`}
      onSubmit={submit}
      onCancel={onClose}
      loading={add.isPending}
      error={error}
      submitLabel="Position anlegen"
    >
      <Stack spacing={2} sx={{ mt: 1 }}>
        {plansQ.isSuccess && drafts.length === 0 && (
          <Alert severity="info">
            Es gibt keinen Patchplan im Entwurf.{' '}
            <Link component={RouterLink} to="/patchplans">
              Zur Patchplanung
            </Link>
          </Alert>
        )}
        <TextField
          select
          fullWidth
          required
          label="Patchplan (Entwurf)"
          value={planId}
          onChange={(e) => setPlanId(e.target.value)}
          disabled={drafts.length === 0}
          helperText={plansQ.isLoading ? 'Lade Pläne …' : undefined}
        >
          {drafts.map((p) => (
            <MenuItem key={p.id} value={String(p.id)}>
              {p.title}
              {p._count ? ` (${p._count.items} Positionen)` : ''}
            </MenuItem>
          ))}
        </TextField>

        <TextField
          select
          fullWidth
          label="Aktion"
          value={action}
          onChange={(e) => setAction(e.target.value as PatchPlanAction)}
        >
          <MenuItem value="CONNECT">Verbinden (Switch-Port → Patchfeld-Port)</MenuItem>
          <MenuItem value="DISCONNECT" disabled={!pp}>
            Trennen (bestehende Patchfeld-Verbindung lösen)
          </MenuItem>
        </TextField>

        {action === 'CONNECT' ? (
          <>
            {pp && (
              <Alert severity="warning">
                Der Port ist aktuell mit {pp.patchPanel?.name ?? 'Patchfeld'} · Port {pp.number} verbunden. Für ein
                Umpatchen zuerst eine „Trennen"-Position anlegen, sonst meldet die Planprüfung einen Konflikt.
              </Alert>
            )}
            <EntitySelect
              label="Patchfeld"
              value={panelId}
              onChange={(id) => {
                setPanelId(id);
                setPpPortId('');
              }}
              placeholder="suchen …"
              options={(panels ?? [])
                .filter((p) => siteId == null || p.rack?.room?.floor?.building?.site?.id === siteId)
                .map((p) => ({
                  id: p.id,
                  label: p.name,
                  sub: [p.medium === 'FIBER' ? 'Glasfaser' : 'Kupfer', p.rack?.name].filter(Boolean).join(' · '),
                }))}
            />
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
        ) : (
          pp && (
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              Geplant wird das Trennen von {pp.patchPanel?.name ?? 'Patchfeld'} · Port {pp.number}
              {pp.outlet ? ` (Datendose ${pp.outlet.label})` : ''}.
            </Typography>
          )
        )}

        <TextField
          fullWidth
          label="Notiz"
          value={note}
          multiline
          minRows={2}
          onChange={(e) => setNote(e.target.value)}
          slotProps={{
            htmlInput: { maxLength: 1000 },
          }}
        />
      </Stack>
    </FormDialog>
  );
}
