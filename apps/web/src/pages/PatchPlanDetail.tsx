import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  AlertTitle,
  Box,
  Card,
  CardContent,
  Checkbox,
  Chip,
  IconButton,
  Stack,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
  TextField,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import CheckIcon from '@mui/icons-material/Check';
import PublishIcon from '@mui/icons-material/Publish';
import UndoIcon from '@mui/icons-material/Undo';
import PrintIcon from '@mui/icons-material/Print';
import FactCheckIcon from '@mui/icons-material/FactCheck';
import AssignmentIcon from '@mui/icons-material/Assignment';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';
import { api } from '../api/client';
import { queryKeys, useDetail } from '../api/queries';
import { useRole } from '../lib/useRole';
import { errorMessage, errorStatus, formatDateTime } from '../lib/format';
import { panelPortPath, portPath } from '../lib/chain';
import { toast } from '../lib/toast';
import { useAuth } from '../store/auth';
import { useRecentlyOpened } from '../lib/useRecentlyOpened';
import { PATCH_PLAN_STATUS, patchPlanActionLabel } from '../lib/labels';
import { ScrollTable } from '../components/ScrollTable';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { EmptyState } from '../components/EmptyState';
import { EntityLink } from '../components/EntityLink';
import { AddPlanItemForm } from '../components/patchplan/AddPlanItemForm';
import { FormDialog } from '../components/FormDialog';
import type { PatchPlan, PatchPlanCheckResult, PatchPlanItem } from '../types';

/** Aktuelle Gegenstelle des Switch-Ports einer Position (Ist-Zustand). */
function switchPortCurrent(it: PatchPlanItem): string {
  const sp = it.switchPort;
  if (!sp) return '';
  if (sp.patchPanelPort)
    return `aktuell: ${sp.patchPanelPort.patchPanel?.name ?? 'Patchfeld'} · Port ${sp.patchPanelPort.number}`;
  if (sp.device) return `aktuell: Gerät ${sp.device.name} (direkt)`;
  if (sp.linkedPort) return `aktuell: Uplink ${sp.linkedPort.switch?.hostname ?? ''} ${sp.linkedPort.name}`;
  return 'aktuell: frei';
}

/** Aktuell am Ziel-Patchfeld-Port angeschlossener Switch-Port (Ist-Zustand). */
function panelPortCurrent(it: PatchPlanItem): string {
  const pp = it.patchPanelPort;
  if (!pp) return '';
  const sp = pp.switchPort;
  if (sp) return `aktuell: ${sp.switch?.hostname ?? 'Netzwerkgeräte'} ${sp.name}`;
  return 'aktuell: frei';
}

export function PatchPlanDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const { isAdmin, canWrite } = useRole();
  const [error, setError] = useState<string>();
  const [completion, setCompletion] = useState<{ version?: string; open: number } | null>(null);
  const [completionNote, setCompletionNote] = useState('');
  const [check, setCheck] = useState<PatchPlanCheckResult | null>(null);
  const me = useAuth((s) => s.user);

  const q = useDetail<PatchPlan>(queryKeys.patchplans.detail(id), `/patchplans/${id}`, { refetchInterval: 10000 });
  const plan = q.data;
  useRecentlyOpened(
    plan && {
      path: `/patchplans/${plan.id}`,
      label: plan.title,
      type: 'Patchplan',
      sub: PATCH_PLAN_STATUS[plan.status].label,
    },
  );

  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: queryKeys.patchplans.detail(id) }),
      qc.invalidateQueries({ queryKey: queryKeys.patchplans.all }),
    ]);

  const action = useMutation({
    mutationFn: async (path: 'approve' | 'reopen' | 'implement') => (await api.post(`/patchplans/${id}/${path}`, path === 'implement' ? { expectedUpdatedAt: completion?.version, openItemsReason: completionNote } : {})).data,
    onSuccess: async (_res, path) => {
      setError(undefined);
      setCheck(null);
      if (path === 'implement') {
        setCompletion(null);
        toast.success('Patchplan umgesetzt – die Verbindungen sind jetzt dokumentiert.');
        // Betroffene Ansichten (Ports, Patchfelder, Dosen) neu laden.
        await Promise.all([
          qc.invalidateQueries({ queryKey: queryKeys.switches.details }),
          qc.invalidateQueries({ queryKey: queryKeys.patchpanels.details }),
          qc.invalidateQueries({ queryKey: queryKeys.outlets.all }),
          qc.invalidateQueries({ queryKey: queryKeys.dashboard.stats }),
        ]);
      }
      await refresh();
    },
    onError: (e, path) => {
      // Umsetzen mit Konflikten: 409 mit conflicts[] → je Position anzeigen.
      const body = (e as { response?: { data?: Partial<PatchPlanCheckResult> } }).response?.data;
      if (path === 'implement' && errorStatus(e) === 409 && Array.isArray(body?.conflicts)) {
        setCheck({ ok: false, conflicts: body!.conflicts! });
      }
      setError(errorMessage(e));
    },
  });

  const runCheck = useMutation({
    mutationFn: async () => (await api.post<PatchPlanCheckResult>(`/patchplans/${id}/check`)).data,
    onSuccess: (res) => {
      setError(undefined);
      setCheck(res);
      if (res.ok) toast.success('Keine Konflikte – der Plan kann umgesetzt werden.');
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const removeItem = useMutation({
    mutationFn: async (itemId: number) => {
      await api.delete(`/patchplans/items/${itemId}`);
    },
    onSuccess: () => {
      setError(undefined);
      setCheck(null);
      refresh();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  // Arbeitsliste: „erledigt"-Häkchen liegen am Server (teamweit, mit Name und Zeitpunkt).
  // Optimistisch setzen, damit das Abhaken vor Ort auch bei träger Verbindung sofort reagiert.
  const planKey = queryKeys.patchplans.detail(id);
  const setDone = useMutation({
    mutationFn: async ({ itemId, done }: { itemId: number; done: boolean }) =>
      (await api.patch<PatchPlan>(`/patchplans/${id}/items/${itemId}/done`, { done, expectedUpdatedAt: plan?.items?.find(item => item.id === itemId)?.updatedAt })).data,
    onMutate: async ({ itemId, done }) => {
      await qc.cancelQueries({ queryKey: planKey });
      const previous = qc.getQueryData<PatchPlan>(planKey);
      qc.setQueryData<PatchPlan>(
        planKey,
        (old) =>
          old && {
            ...old,
            items: old.items?.map((it) =>
              it.id !== itemId
                ? it
                : {
                    ...it,
                    doneAt: done ? new Date().toISOString() : null,
                    doneBy: done && me ? { id: me.id, name: me.name } : null,
                  },
            ),
          },
      );
      return { previous };
    },
    onSuccess: () => setError(undefined),
    onError: (e, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(planKey, ctx.previous);
      setError(errorMessage(e));
    },
    // Immer neu laden: der Kollege kann zeitgleich andere Positionen abgehakt haben.
    onSettled: () => qc.invalidateQueries({ queryKey: planKey }),
  });

  // Konflikte je Position (aus Prüfung oder 409-Antwort).
  const conflictsByItem = useMemo(() => {
    const m = new Map<number, string[]>();
    for (const c of check?.conflicts ?? []) m.set(c.itemId, [...(m.get(c.itemId) ?? []), c.message]);
    return m;
  }, [check]);

  return (
    <QueryState
      query={q}
      backTo="/patchplans"
      backLabel="Zurück zur Patchplanung"
      notFoundTitle="Patchplan nicht gefunden"
    >
      {(p) => {
        const items = p.items ?? [];
        const isDraft = p.status === 'DRAFT';
        const isApproved = p.status === 'APPROVED';
        const isImplemented = p.status === 'IMPLEMENTED';
        const showActionsCol = isDraft && canWrite;
        const doneCount = items.filter((it) => it.doneAt != null).length;
        const canTick = canWrite && isApproved;
        // Begründung, warum die Häkchen gesperrt sind (Tooltip); bei umgesetzten Plänen reine Anzeige.
        const tickHint = canTick
          ? ''
          : isImplemented
            ? 'Plan ist umgesetzt – die Häkchen sind nur noch Dokumentation.'
            : !isApproved
              ? 'Abhaken ist erst nach der Genehmigung des Plans möglich.'
              : 'Abhaken dürfen nur Administratoren und Techniker.';
        return (
          <Box>
            <FormDialog open={!!completion} title="Patchplan abschließen" onCancel={() => setCompletion(null)} onSubmit={() => action.mutateAsync('implement').then(() => undefined)} loading={action.isPending} error={error} submitLabel="Dokumentation umsetzen"><Stack spacing={2} sx={{ mt: 1 }}><Typography>{doneCount} von {items.length} Positionen physisch erledigt. Mit der Umsetzung werden die geplanten Verbindungen atomar in die Dokumentation übernommen.</Typography>{!!completion?.open && <><Alert severity="warning">{completion.open} Positionen sind noch offen. Die Umsetzung erfordert eine Begründung.</Alert><TextField label="Begründung für offene Positionen" multiline required value={completionNote} onChange={event => setCompletionNote(event.target.value)} /></>}</Stack></FormDialog>
            <PageHeader
              title={p.title}
              icon={<AssignmentIcon />}
              breadcrumbs={[{ label: 'Patchplanung', to: '/patchplans' }, { label: p.title }]}
              meta={
                <Chip
                  size="small"
                  label={PATCH_PLAN_STATUS[p.status].label}
                  color={PATCH_PLAN_STATUS[p.status].color}
                />
              }
              subtitle={
                <>
                  {p.description && (
                    <Box component="span" sx={{ display: 'block' }}>
                      {p.description}
                    </Box>
                  )}
                  <Box component="span">
                    {p.createdBy?.name ? `Erstellt von ${p.createdBy.name}` : 'Erstellt'} am{' '}
                    {formatDateTime(p.createdAt)}
                    {p.approvedAt ? ` · genehmigt ${formatDateTime(p.approvedAt)}` : ''}
                    {p.implementedAt ? ` · umgesetzt ${formatDateTime(p.implementedAt)}` : ''}
                    {p.completionNote && <Box component="span" sx={{ display: 'block' }}>Abschlussbegründung: {p.completionNote}</Box>}
                  </Box>
                </>
              }
              actionItems={[
                { key: 'print', label: 'Arbeitsliste drucken', icon: <PrintIcon />, disabled: items.length === 0, onClick: () => window.print() },
                ...(!isImplemented ? [{ key: 'check', label: runCheck.isPending ? 'Pr\u00fcfe \u2026' : 'Plan pr\u00fcfen', icon: <FactCheckIcon />, disabled: runCheck.isPending || items.length === 0, onClick: () => runCheck.mutate() }] : []),
                ...(isApproved && isAdmin ? [{ key: 'reopen', label: 'Zur\u00fcck zu Entwurf', icon: <UndoIcon />, disabled: action.isPending, onClick: () => action.mutate('reopen') }] : []),
                ...(isDraft && isAdmin ? [{ key: 'approve', label: 'Genehmigen', icon: <CheckIcon />, primary: true, disabled: action.isPending || items.length === 0, onClick: () => action.mutate('approve') }] : []),
                ...(isApproved && canWrite ? [{ key: 'implement', label: 'Dokumentation umsetzen', icon: <PublishIcon />, primary: true, disabled: action.isPending, onClick: () => { setCompletionNote(''); setCompletion({ version: p.updatedAt, open: items.length - doneCount }); } }] : []),
              ]}
            />

            {/* Nur im Druck: Kopfzeile der Arbeitsliste. */}
            <Box sx={{ display: 'none', displayPrint: 'block', mb: 2 }}>
              <Typography variant="h5">Arbeitsliste – {p.title}</Typography>
              <Typography variant="body2">
                Status: {PATCH_PLAN_STATUS[p.status].label} · {items.length} Position(en) · gedruckt{' '}
                {formatDateTime(new Date())}
              </Typography>
              {p.description && <Typography variant="body2">{p.description}</Typography>}
            </Box>

            {error && (
              <Alert severity="error" sx={{ mb: 2, displayPrint: 'none' }} onClose={() => setError(undefined)}>
                {error}
              </Alert>
            )}
            {check && !check.ok && (
              <Alert severity="warning" sx={{ mb: 2, displayPrint: 'none' }} onClose={() => setCheck(null)}>
                <AlertTitle>{check.conflicts.length} Konflikt(e) – der Plan kann so nicht umgesetzt werden</AlertTitle>
                Die betroffenen Positionen sind unten markiert. Position anpassen oder entfernen und erneut prüfen.
              </Alert>
            )}
            {check?.ok && (
              <Alert severity="success" sx={{ mb: 2, displayPrint: 'none' }} onClose={() => setCheck(null)}>
                Prüfung ohne Konflikte{isApproved ? ' – der Plan kann umgesetzt werden.' : '.'}
              </Alert>
            )}
            {isImplemented && (
              <Alert severity="info" sx={{ mb: 2, displayPrint: 'none' }}>
                Dieser Plan wurde umgesetzt; die Positionen sind nur noch zur Dokumentation sichtbar.
              </Alert>
            )}

            <Card sx={{ mb: 2, '@media print': { boxShadow: 'none' } }}>
              <CardContent>
                <Stack
                  direction="row"
                  useFlexGap
                  sx={{
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    mb: 1,
                  }}
                >
                  <Typography variant="subtitle1" component="h2">
                    Geplante Änderungen
                  </Typography>
                  {items.length > 0 && (
                    <Typography
                      variant="body2"
                      sx={{
                        color: 'text.secondary',
                      }}
                    >
                      {doneCount} von {items.length} erledigt
                    </Typography>
                  )}
                </Stack>
                {items.length === 0 ? (
                  <EmptyState
                    compact
                    title="Noch keine Positionen"
                    description={
                      isDraft && canWrite
                        ? 'Unten eine Verbindung oder Trennung hinzufügen. Belegte Ports werden in der Auswahl angezeigt.'
                        : 'Dieser Plan enthält keine Positionen.'
                    }
                  />
                ) : (
                  <ScrollTable size="small" aria-label="Positionen des Patchplans">
                    <TableHead>
                      <TableRow>
                        <TableCell padding="checkbox" aria-label="Erledigt" />
                        <TableCell>Aktion</TableCell>
                        <TableCell>Switch-Port</TableCell>
                        <TableCell>Patchfeld-Port / Datendose</TableCell>
                        <TableCell>Notiz</TableCell>
                        <TableCell>Erledigt von / am</TableCell>
                        <TableCell sx={{ displayPrint: 'none' }}>Prüfung</TableCell>
                        {showActionsCol && <TableCell align="right" sx={{ displayPrint: 'none' }} />}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {items.map((it) => {
                        const conflicts = conflictsByItem.get(it.id) ?? [];
                        const sp = it.switchPort;
                        const pp = it.patchPanelPort;
                        const isDone = it.doneAt != null;
                        return (
                          <TableRow
                            key={it.id}
                            hover
                            selected={conflicts.length > 0}
                            sx={{ opacity: isDone ? 0.6 : 1, '@media print': { opacity: 1 } }}
                          >
                            <TableCell padding="checkbox">
                              {/* span: ein deaktiviertes Element löst selbst keinen Tooltip aus. */}
                              <Tooltip title={tickHint}>
                                <span>
                                  <Checkbox
                                    size="small"
                                    checked={isDone}
                                    disabled={!canTick}
                                    onChange={(e) => setDone.mutate({ itemId: it.id, done: e.target.checked })}
                                    sx={{ '@media print': { '& svg': { color: 'black' } } }}
                                    slotProps={{
                                      input: { 'aria-label': `Position ${it.id} als erledigt markieren` },
                                    }}
                                  />
                                </span>
                              </Tooltip>
                            </TableCell>
                            <TableCell>
                              <Chip
                                size="small"
                                color={it.action === 'CONNECT' ? 'success' : 'warning'}
                                label={patchPlanActionLabel[it.action]}
                              />
                            </TableCell>
                            <TableCell>
                              {sp?.switch ? (
                                <EntityLink to={portPath(sp.switch.id, sp.id)} fontWeight={600}>
                                  {sp.switch.hostname} · {sp.name}
                                </EntityLink>
                              ) : (
                                <>{sp?.name ?? `#${it.switchPortId}`}</>
                              )}
                              <Typography
                                variant="caption"
                                sx={{
                                  color: 'text.secondary',
                                  display: 'block',
                                }}
                              >
                                {switchPortCurrent(it)}
                              </Typography>
                            </TableCell>
                            <TableCell>
                              {pp ? (
                                <>
                                  <EntityLink
                                    to={panelPortPath(pp.patchPanel?.id ?? pp.patchPanelId, pp.number)}
                                    fontWeight={600}
                                  >
                                    {pp.patchPanel?.name ?? 'Patchfeld'} · Port {pp.number}
                                  </EntityLink>
                                  <Typography
                                    variant="caption"
                                    sx={{
                                      color: 'text.secondary',
                                      display: 'block',
                                    }}
                                  >
                                    {pp.outlet ? (
                                      <>
                                        Datendose{' '}
                                        <EntityLink to={`/outlets/${pp.outlet.id}`}>{pp.outlet.label}</EntityLink>
                                        {pp.outlet.room ? (
                                          <>
                                            {' '}
                                            · Raum{' '}
                                            <EntityLink to={`/rooms/${pp.outlet.room.id}`}>
                                              {pp.outlet.room.name}
                                            </EntityLink>
                                          </>
                                        ) : (
                                          ''
                                        )}
                                      </>
                                    ) : (
                                      'ohne Datendose'
                                    )}
                                    {' · '}
                                    {panelPortCurrent(it)}
                                  </Typography>
                                </>
                              ) : (
                                <Typography
                                  variant="body2"
                                  sx={{
                                    color: 'text.secondary',
                                  }}
                                >
                                  {it.action === 'DISCONNECT' ? 'Verbindung des Switch-Ports lösen' : '-'}
                                </Typography>
                              )}
                            </TableCell>
                            <TableCell>{it.note ?? ''}</TableCell>
                            <TableCell>
                              {it.doneAt && (
                                <>
                                  {it.doneBy?.name ?? 'unbekannt'}
                                  <Typography
                                    variant="caption"
                                    sx={{
                                      color: 'text.secondary',
                                      display: 'block',
                                    }}
                                  >
                                    {formatDateTime(it.doneAt)}
                                  </Typography>
                                </>
                              )}
                            </TableCell>
                            <TableCell sx={{ displayPrint: 'none' }}>
                              {conflicts.length > 0 ? (
                                <Stack spacing={0.25}>
                                  {conflicts.map((m, i) => (
                                    <Typography
                                      key={i}
                                      variant="caption"
                                      sx={{
                                        color: 'error.main',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 0.5,
                                      }}
                                    >
                                      <ErrorOutlineIcon fontSize="inherit" /> {m}
                                    </Typography>
                                  ))}
                                </Stack>
                              ) : check ? (
                                <Typography
                                  variant="caption"
                                  sx={{
                                    color: 'success.main',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 0.5,
                                  }}
                                >
                                  <CheckCircleOutlineIcon fontSize="inherit" /> ok
                                </Typography>
                              ) : null}
                            </TableCell>
                            {showActionsCol && (
                              <TableCell align="right" sx={{ displayPrint: 'none' }}>
                                <Tooltip title="Position entfernen">
                                  <IconButton
                                    size="small"
                                    color="error"
                                    disabled={removeItem.isPending}
                                    aria-label={`Position ${it.id} entfernen`}
                                    onClick={() => removeItem.mutate(it.id)}
                                  >
                                    <DeleteIcon fontSize="small" />
                                  </IconButton>
                                </Tooltip>
                              </TableCell>
                            )}
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </ScrollTable>
                )}
              </CardContent>
            </Card>

            {/* Nur im Druck: Unterschriftszeile. */}
            <Box sx={{ display: 'none', displayPrint: 'block', mt: 4 }}>
              <Typography variant="body2">
                Ausgeführt von: ____________________________ &nbsp;&nbsp; Datum: ______________
              </Typography>
            </Box>

            {isDraft && canWrite && (
              <AddPlanItemForm
                planId={p.id}
                items={items}
                onAdded={() => {
                  setCheck(null);
                  refresh();
                }}
              />
            )}
          </Box>
        );
      }}
    </QueryState>
  );
}
