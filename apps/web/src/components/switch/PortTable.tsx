import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, Chip, Stack, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import FactCheckIcon from '@mui/icons-material/FactCheck';
import UndoIcon from '@mui/icons-material/Undo';
import { useUnsavedChanges } from '../../lib/unsavedChanges';
import { api } from '../../api/client';
import { errorMessage } from '../../lib/format';
import { toast } from '../../lib/toast';
import { ScrollTable } from '../ScrollTable';
import type { Port, SwitchModel, Vlan } from '../../types';
import type { PortDraftApi, PortRowsResponse } from './portDraft';
import { PortTableRow } from './PortTableRow';
import { SPEED_OPTIONS, switchInvalidationKeys } from './portUtils';

export interface PortTableProps {
  sw: Pick<SwitchModel, 'id' | 'kind'>;
  /** Ports in Anzeige-Reihenfolge (aktuelle Query-Daten). */
  ports: Port[];
  /** Bereits geladene VLANs (stabile Referenz, sonst rendern alle Zeilen neu). */
  vlans: Vlan[];
  /** false = schreibgeschützte Tabelle (Rolle „Leser"). */
  canEdit: boolean;
  /** Entwurf aus `usePortDraft` – gehört der Detailseite, die `dirty` ebenfalls braucht. */
  draft: PortDraftApi;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Tabellenmodus „Portliste bearbeiten": viele Ports mit JE EIGENEN Werten in einem
 * Durchgang (PATCH /switches/:id/ports, optional als Probelauf). Tab läuft zeilenweise,
 * Enter springt in dieselbe Spalte der nächsten Zeile (Umschalt+Enter zurück).
 * Gespeichert wird alles oder nichts; Konflikte erscheinen an der jeweiligen Zeile.
 */
export function PortTable({ sw, ports, vlans, canEdit, draft }: PortTableProps) {
  const qc = useQueryClient();
  const speedListId = useId();
  const [error, setError] = useState<string>();
  const { items, dirty, conflicts, setCell, setConflicts, reset } = draft;
  const showMedium = sw.kind !== 'SD_RED';

  // Browser-Warnung beim Schließen/Neuladen mit ungespeicherten Änderungen.
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const send = useMutation({
    mutationFn: async (dryRun: boolean) =>
      (await api.patch<PortRowsResponse>(`/switches/${sw.id}/ports`, { items, dryRun })).data,
    onSuccess: async (res, dryRun) => {
      setError(undefined);
      setConflicts(res.items);
      const conflictCount = res.items.filter((i) => i.status === 'conflict').length;
      if (conflictCount > 0) {
        toast.error(
          `${plural(conflictCount, 'Konflikt', 'Konflikte')} – ${dryRun ? 'bitte korrigieren.' : 'es wurde nichts gespeichert.'}`,
        );
        return;
      }
      if (dryRun) {
        const ok = res.items.filter((i) => i.status === 'ok').length;
        toast.success(`Prüfung ohne Konflikte – ${plural(ok, 'Port würde', 'Ports würden')} geändert.`);
        return;
      }
      // Erst neu laden, dann den Entwurf verwerfen – so springt keine Zelle kurz auf den Altwert.
      await Promise.all(switchInvalidationKeys(sw.id).map((k) => qc.invalidateQueries({ queryKey: k })));
      reset();
      toast.success(`${plural(res.applied, 'Port', 'Ports')} gespeichert.`);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  useUnsavedChanges(dirty, 'Portliste', () => send.mutateAsync(false));

  // Enter = gleiche Spalte, nächste Zeile (delegiert – kein Handler je Zelle).
  const onKeyDown = (e: KeyboardEvent<HTMLTableSectionElement>) => {
    if (e.key !== 'Enter') return;
    const { row, col } = (e.target as HTMLElement).dataset;
    if (row == null || col == null) return;
    e.preventDefault();
    const target = Number(row) + (e.shiftKey ? -1 : 1);
    const next = e.currentTarget.querySelector<HTMLElement>(`[data-row="${target}"][data-col="${col}"]`);
    next?.focus();
    if (next instanceof HTMLInputElement) next.select();
  };

  const busy = send.isPending;

  return (
    <Box>
      {canEdit && (
        <Stack
          direction="row"
          spacing={1}
          sx={{
            alignItems: 'center',
            mb: 1,
            flexWrap: 'wrap',
            rowGap: 1,
            displayPrint: 'none',
          }}
        >
          <Chip
            size="small"
            color={dirty ? 'warning' : 'default'}
            variant={dirty ? 'filled' : 'outlined'}
            label={dirty ? plural(items.length, 'Änderung', 'Änderungen') : 'Keine Änderungen'}
            aria-live="polite"
          />
          {conflicts.size > 0 && (
            <Chip size="small" color="error" label={plural(conflicts.size, 'Konflikt', 'Konflikte')} />
          )}
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              flex: 1,
              minWidth: 200,
            }}
          >
            Tab: nächste Zelle · Enter: gleiche Spalte, nächste Zeile
          </Typography>
          <Button
            size="small"
            startIcon={<UndoIcon />}
            disabled={!dirty || busy}
            onClick={() => {
              reset();
              setError(undefined);
            }}
          >
            Verwerfen
          </Button>
          <Button
            size="small"
            variant="outlined"
            startIcon={<FactCheckIcon />}
            disabled={!dirty || busy}
            onClick={() => send.mutate(true)}
          >
            Prüfen
          </Button>
          <Button
            size="small"
            variant="contained"
            startIcon={<SaveIcon />}
            disabled={!dirty || busy}
            onClick={() => send.mutate(false)}
          >
            {busy && send.variables === false ? 'Speichere …' : 'Speichern'}
          </Button>
        </Stack>
      )}
      {error && (
        <Alert severity="error" sx={{ mb: 1 }} onClose={() => setError(undefined)}>
          {error}
        </Alert>
      )}

      <ScrollTable size="small" aria-label="Portliste">
        <TableHead>
          <TableRow>
            <TableCell>Nr.</TableCell>
            <TableCell>Name</TableCell>
            <TableCell>Beschreibung</TableCell>
            <TableCell>VLAN</TableCell>
            <TableCell>Geschwindigkeit</TableCell>
            <TableCell>Duplex</TableCell>
            <TableCell>Modus</TableCell>
            {showMedium && <TableCell>Medium</TableCell>}
          </TableRow>
        </TableHead>
        <TableBody onKeyDown={canEdit ? onKeyDown : undefined}>
          {ports.map((p, i) => (
            <PortTableRow
              key={p.id}
              port={p}
              index={i}
              patch={draft.draft.get(p.id)}
              conflict={conflicts.get(p.id)}
              vlans={vlans}
              showMedium={showMedium}
              readOnly={!canEdit}
              speedListId={speedListId}
              onCell={setCell}
            />
          ))}
        </TableBody>
      </ScrollTable>
      <datalist id={speedListId}>
        {SPEED_OPTIONS.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </Box>
  );
}
