/* eslint-disable react-refresh/only-export-components -- Formular-/Hilfsfunktionen gehören fachlich zur Komponente; Fast Refresh lädt diese Datei dann vollständig neu. */
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Chip,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import PlaylistAddCheckIcon from '@mui/icons-material/PlaylistAddCheck';
import { api } from '../../api/client';
import { queryKeys, useSwitches } from '../../api/queries';
import { errorMessage } from '../../lib/format';
import { toast } from '../../lib/toast';
import { EntitySelect } from '../EntitySelect';
import type { PatchPanel, Port } from '../../types';

// Antwort von POST /patchpanels/:id/bulk-patch (lokal, bis types.ts erweitert ist).
export type BulkRowStatus = 'ok' | 'conflict' | 'skipped';
export interface BulkPatchRow {
  panelPortNumber: number;
  switchPortId: number | null;
  switchPortName: string | null;
  status: BulkRowStatus;
  reason?: string;
}
export interface BulkPatchResult {
  items: BulkPatchRow[];
  applied: number;
}

export const bulkStatusLabel: Record<BulkRowStatus, string> = {
  ok: 'OK',
  conflict: 'Konflikt',
  skipped: 'Übersprungen',
};
export const bulkStatusColor: Record<BulkRowStatus, 'success' | 'error' | 'default'> = {
  ok: 'success',
  conflict: 'error',
  skipped: 'default',
};

/** Statuschip einer Probelauf-/Ergebniszeile. */
export function BulkStatusChip({ status }: { status: BulkRowStatus }) {
  return (
    <Chip
      size="small"
      label={bulkStatusLabel[status]}
      color={bulkStatusColor[status]}
      variant={status === 'skipped' ? 'outlined' : 'filled'}
    />
  );
}

/** WAN-Ports einer SD-RED sind keine Daten-Ports (gleiche Regel wie im Backend). */
const isDataPort = (kind: string | undefined, name: string) => !(kind === 'SD_RED' && name.startsWith('WAN'));

/**
 * Massen-Patchung „Patchfeld-Ports von–bis 1:1 auf Switch-Ports ab Nr. N".
 * Zweistufig: erst Probelauf (Tabelle mit ok/Konflikt/übersprungen + Grund),
 * dann „Übernehmen" – nur die OK-Zeilen werden geschrieben.
 */
export function BulkPatchDialog({
  open,
  onClose,
  panel,
  siteId,
  onApplied,
}: {
  open: boolean;
  onClose: () => void;
  panel: PatchPanel;
  /** Standort des Patchfelds (Vorfilter der Switch-Auswahl). */
  siteId?: number;
  onApplied: () => void;
}) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const qc = useQueryClient();

  const [switchId, setSwitchId] = useState<number | ''>('');
  const [allSites, setAllSites] = useState(false);
  const [from, setFrom] = useState('1');
  const [to, setTo] = useState(String(panel.portCount));
  const [start, setStart] = useState('1');
  const [preview, setPreview] = useState<BulkPatchRow[] | null>(null);
  const [error, setError] = useState<string>();

  // Beim Öffnen zurücksetzen.
  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Formular beim Öffnen zurücksetzen; der Dialog bleibt gemountet
    setSwitchId('');
    setFrom('1');
    setTo(String(panel.portCount));
    setStart('1');
    setPreview(null);
    setError(undefined);
  }, [open, panel.portCount]);

  const { data: switches } = useSwitches({ enabled: open });
  const switchOptions = useMemo(
    () =>
      (switches ?? [])
        .filter((s) => allSites || siteId == null || s.rack?.room?.floor?.building?.site?.id === siteId)
        .map((s) => ({
          id: s.id,
          label: s.hostname,
          sub: [s.rack?.name, s.rack?.room?.name].filter(Boolean).join(' · ') || undefined,
        })),
    [switches, allSites, siteId],
  );
  const selectedSwitch = switches?.find((s) => s.id === switchId);

  const { data: ports } = useQuery({
    queryKey: queryKeys.ports.bySwitch(switchId),
    queryFn: async () => (await api.get<Port[]>('/ports', { params: { switchId } })).data,
    enabled: open && switchId !== '',
  });
  // Reihenfolge wie im Backend: nach ID, nur Daten-Ports.
  const dataPorts = useMemo(
    () => (ports ?? []).filter((p) => isDataPort(selectedSwitch?.kind, p.name)),
    [ports, selectedSwitch?.kind],
  );
  const startIdx = Number(start);
  const count = Math.max(0, Number(to) - Number(from) + 1);
  const startPort = dataPorts[startIdx - 1];
  const endPort = dataPorts[startIdx - 1 + count - 1];

  const body = (dryRun: boolean) => ({
    switchId: Number(switchId),
    panelPortFrom: Number(from),
    panelPortTo: Number(to),
    switchPortStart: startIdx,
    dryRun,
  });
  const validate = (): string | null => {
    if (switchId === '') return 'Bitte einen Netzwerkknoten wählen.';
    const a = Number(from),
      b = Number(to);
    if (!Number.isInteger(a) || a < 1 || !Number.isInteger(b) || b < 1)
      return 'Portbereich muss aus positiven ganzen Zahlen bestehen.';
    if (b < a) return '„bis"-Port muss größer oder gleich dem „von"-Port sein.';
    if (!Number.isInteger(startIdx) || startIdx < 1) return 'Start-Switch-Port muss eine positive ganze Zahl sein.';
    return null;
  };

  const dryRun = useMutation({
    mutationFn: async () => (await api.post<BulkPatchResult>(`/patchpanels/${panel.id}/bulk-patch`, body(true))).data,
    onSuccess: (r) => {
      setError(undefined);
      setPreview(r.items);
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const apply = useMutation({
    mutationFn: async () => (await api.post<BulkPatchResult>(`/patchpanels/${panel.id}/bulk-patch`, body(false))).data,
    onSuccess: (r) => {
      toast.success(`${r.applied} Verbindung(en) übernommen.`);
      void qc.invalidateQueries({ queryKey: queryKeys.patchpanels.all });
      void qc.invalidateQueries({ queryKey: queryKeys.switches.details });
      void qc.invalidateQueries({ queryKey: queryKeys.outlets.all });
      if (switchId !== '') void qc.invalidateQueries({ queryKey: queryKeys.ports.bySwitch(switchId) });
      onApplied();
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const runPreview = () => {
    const msg = validate();
    if (msg) {
      setError(msg);
      return;
    }
    dryRun.mutate();
  };
  const okCount = preview?.filter((r) => r.status === 'ok').length ?? 0;
  const busy = dryRun.isPending || apply.isPending;
  // Jede Eingabeänderung macht den Probelauf ungültig.
  const invalidate = () => setPreview(null);

  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      maxWidth="md"
      fullWidth
      fullScreen={fullScreen}
      aria-labelledby="bulk-patch-title"
    >
      <DialogTitle id="bulk-patch-title">Patchfeld-Ports auf Netzwerkknoten patchen</DialogTitle>
      <DialogContent>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
            mb: 2,
          }}
        >
          Verbindet die Patchfeld-Ports des Bereichs 1:1 mit aufeinanderfolgenden Switch-Ports. Erst Probelauf, dann
          Übernehmen – bereits belegte Ports werden als Konflikt gemeldet und nicht verändert.
        </Typography>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(undefined)}>
            {error}
          </Alert>
        )}
        <Stack spacing={2}>
          <EntitySelect
            label="Netzwerkknoten"
            value={switchId}
            required
            onChange={(id) => {
              setSwitchId(id);
              setStart('1');
              invalidate();
            }}
            placeholder="Switch suchen …"
            options={switchOptions}
          />
          {siteId != null && (
            <FormControlLabel
              control={<Checkbox size="small" checked={allSites} onChange={(e) => setAllSites(e.target.checked)} />}
              label={<Typography variant="body2">Netzwerkknoten aller Standorte anzeigen</Typography>}
            />
          )}
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Patchfeld-Port von"
              type="number"
              value={from}
              fullWidth
              required
              onChange={(e) => {
                setFrom(e.target.value);
                invalidate();
              }}
              slotProps={{
                htmlInput: { min: 1, max: panel.portCount },
              }}
            />
            <TextField
              label="Patchfeld-Port bis"
              type="number"
              value={to}
              fullWidth
              required
              onChange={(e) => {
                setTo(e.target.value);
                invalidate();
              }}
              slotProps={{
                htmlInput: { min: 1, max: panel.portCount },
              }}
            />
            <TextField
              label="Start-Switch-Port (Nr.)"
              type="number"
              value={start}
              fullWidth
              required
              disabled={switchId === ''}
              helperText={
                switchId === ''
                  ? 'Position in der Portreihenfolge des Switches'
                  : startPort
                    ? `= ${startPort.name}${endPort ? ` … ${endPort.name}` : ''}`
                    : 'Kein Port an dieser Position'
              }
              onChange={(e) => {
                setStart(e.target.value);
                invalidate();
              }}
              slotProps={{
                htmlInput: { min: 1, max: Math.max(1, dataPorts.length) },
              }}
            />
          </Stack>
          {switchId !== '' && count > 0 && (
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              {count} Verbindung(en): Port {from}–{to} → {selectedSwitch?.hostname} {startPort?.name ?? '?'} …{' '}
              {endPort?.name ?? '(nicht genug Ports)'}
              {selectedSwitch?.kind === 'SD_RED' ? ' (WAN-Ports ausgenommen)' : ''}
            </Typography>
          )}
          <Box>
            <Button
              variant={preview ? 'outlined' : 'contained'}
              startIcon={<PlaylistAddCheckIcon />}
              disabled={busy}
              onClick={runPreview}
            >
              {dryRun.isPending ? 'Prüfe …' : 'Probelauf'}
            </Button>
          </Box>
          {preview && (
            <>
              <Alert
                severity={okCount === 0 ? 'warning' : preview.some((r) => r.status === 'conflict') ? 'info' : 'success'}
              >
                Probelauf: {okCount} von {preview.length} Verbindungen möglich
                {preview.filter((r) => r.status === 'conflict').length > 0
                  ? `, ${preview.filter((r) => r.status === 'conflict').length} Konflikt(e)`
                  : ''}
                {preview.filter((r) => r.status === 'skipped').length > 0
                  ? `, ${preview.filter((r) => r.status === 'skipped').length} übersprungen`
                  : ''}
                . Es wurde noch nichts geändert.
              </Alert>
              <Box sx={{ maxHeight: 360, overflow: 'auto' }}>
                <Table size="small" stickyHeader aria-label="Probelauf-Ergebnis">
                  <TableHead>
                    <TableRow>
                      <TableCell>Patchfeld-Port</TableCell>
                      <TableCell>Switch-Port</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Grund</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {preview.map((r) => (
                      <TableRow key={r.panelPortNumber} hover>
                        <TableCell>Port {r.panelPortNumber}</TableCell>
                        <TableCell>{r.switchPortName ?? '–'}</TableCell>
                        <TableCell>
                          <BulkStatusChip status={r.status} />
                        </TableCell>
                        <TableCell>
                          <Typography
                            variant="body2"
                            sx={{
                              color: 'text.secondary',
                            }}
                          >
                            {r.reason ?? ''}
                          </Typography>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ gap: 1, px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={busy}>
          Abbrechen
        </Button>
        <Button variant="contained" disabled={!preview || okCount === 0 || busy} onClick={() => apply.mutate()}>
          {apply.isPending ? 'Übernehme …' : `Übernehmen${preview ? ` (${okCount})` : ''}`}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
