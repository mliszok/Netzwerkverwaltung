/* eslint-disable react-refresh/only-export-components -- Feld-Helfer (viewText/viewFlag/viewId) gehören fachlich zur Komponente; Fast Refresh lädt diese Datei dann vollständig neu. */
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IconButton, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import BookmarkAddIcon from '@mui/icons-material/BookmarkAdd';
import DriveFileRenameOutlineIcon from '@mui/icons-material/DriveFileRenameOutline';
import DeleteIcon from '@mui/icons-material/Delete';
import { useTablePreferences } from '../lib/tablePreferences';
import { api } from '../api/client';
import { queryKeys } from '../api/queries';
import { errorMessage } from '../lib/format';
import { toast } from '../lib/toast';
import { FormDialog } from './FormDialog';
import { ConfirmDialog } from './ConfirmDialog';
import type { SavedView } from '../types';

/**
 * Benannte, serverseitig gespeicherte Filter („Ansichten") für Listenseiten.
 *
 * Der gemeinsame Mechanismus: Eine Seite beschreibt ihre Filter einmal als
 * Feld-Deskriptoren – je Feld der aktuelle Wert, der Setzer und die Art des
 * Werts. Daraus kann diese Komponente den Zustand einsammeln (Speichern) und
 * wieder setzen (Laden), ohne die vorhandene Bedienung der Seite zu kennen.
 * Die Seiten behalten also ihre bisherigen Zustands-Hooks (usePersistentState,
 * useSiteFilter mit URL-Parameter); es kommt nur eine Beschreibung dazu.
 *
 *   <SavedViews
 *     scope="devices"
 *     fields={{
 *       site: viewId(siteId, setSiteId),
 *       search: viewText(search, setSearch),
 *       status: viewText(statusFilter, (v) => setStatusFilter(v as DeviceStatus | '')),
 *     }}
 *   />
 *
 * Die Art des Werts (text/flag/id) ist nötig, weil der gespeicherte Zustand vom
 * Server zurückkommt und dort bewusst formfrei abgelegt ist: Beim Laden wird
 * jeder Wert auf die erwartete Art geprüft und sonst auf den Standard gesetzt
 * ('' / false / null). Ein alter oder manipulierter Zustand kann so keine
 * kaputten Werte in die Seite schreiben.
 */

/** Ein Filterfeld der Seite: aktueller Wert + Setzer, nach Art unterschieden. */
export type ViewField =
  | { kind: 'text'; value: string; set: (v: string) => void }
  | { kind: 'flag'; value: boolean; set: (v: boolean) => void }
  | { kind: 'id'; value: number | null; set: (v: number | null) => void };

export type ViewFields = Record<string, ViewField>;

/** Freitext/Auswahl als Zeichenkette ('' = kein Filter). */
export const viewText = (value: string, set: (v: string) => void): ViewField => ({ kind: 'text', value, set });
/** Ein-/Ausschalter (false = kein Filter). */
export const viewFlag = (value: boolean, set: (v: boolean) => void): ViewField => ({ kind: 'flag', value, set });
/** Fremdschlüssel-Auswahl wie der Standortfilter (null = alle). */
export const viewId = (value: number | null, set: (v: number | null) => void): ViewField => ({
  kind: 'id',
  value,
  set,
});

/** Aktuellen Zustand der Seite einsammeln (nur die beschriebenen Felder). */
function collectState(fields: ViewFields): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(fields)) out[key] = field.value;
  return out;
}

/**
 * Gespeicherten Zustand auf die Felder der Seite abbilden. Unbekannte Schlüssel
 * werden verworfen, fehlende oder unpassende Werte auf den Standard gesetzt –
 * eine geladene Ansicht beschreibt damit IMMER den vollständigen Filterzustand
 * (was sie nicht enthält, ist zurückgesetzt).
 */
function normalizeState(fields: ViewFields, raw: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(fields)) {
    const value = raw?.[key];
    switch (field.kind) {
      case 'text':
        out[key] = typeof value === 'string' ? value : '';
        break;
      case 'flag':
        out[key] = value === true;
        break;
      case 'id':
        out[key] = typeof value === 'number' && Number.isFinite(value) ? value : null;
        break;
    }
  }
  return out;
}

/** Geprüften Zustand in die Seite schreiben. */
function applyState(fields: ViewFields, state: Record<string, unknown>) {
  for (const [key, field] of Object.entries(fields)) {
    switch (field.kind) {
      case 'text':
        field.set(state[key] as string);
        break;
      case 'flag':
        field.set(state[key] as boolean);
        break;
      case 'id':
        field.set(state[key] as number | null);
        break;
    }
  }
}

/** Namen wie im Backend vereinheitlichen, damit die Dublettenprüfung hier gleich urteilt. */
const cleanName = (name: string) => name.replace(/\s+/g, ' ').trim();

export function SavedViews({ scope, fields: pageFields }: { scope: string; fields: ViewFields }) {
  const [, , table, setTable] = useTablePreferences(scope);
  const fields = { ...pageFields, table: viewText(table, setTable) };
  const qc = useQueryClient();
  // `fields` wird bei jedem Rendern neu gebildet und trägt die aktuellen Werte.
  // Die Handler unten schließen es bewusst direkt ein: Sie entstehen im selben
  // Rendervorgang und sehen damit immer den gerade gültigen Filterzustand.
  const q = useQuery<SavedView[]>({
    queryKey: queryKeys.savedViews.scope(scope),
    queryFn: async () => (await api.get<SavedView[]>('/saved-views', { params: { scope } })).data,
  });
  const views = useMemo(() => q.data ?? [], [q.data]);

  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveError, setSaveError] = useState<string>();
  /** Gesetzt, wenn beim Speichern der Name schon vergeben ist (Rückfrage statt stillem Überschreiben). */
  const [overwrite, setOverwrite] = useState<SavedView | null>(null);
  const [renaming, setRenaming] = useState<SavedView | null>(null);
  const [renameName, setRenameName] = useState('');
  const [renameError, setRenameError] = useState<string>();
  const [toDelete, setToDelete] = useState<SavedView | null>(null);
  const [deleteError, setDeleteError] = useState<string>();

  // Die ausgewählte Ansicht wird nicht gemerkt, sondern aus dem Filterzustand
  // abgeleitet: Ändert die Benutzerin danach einen Filter von Hand, steht die
  // Auswahl von selbst wieder auf „keine Ansicht" – ohne Sonderbehandlung in
  // den Seiten.
  const current = JSON.stringify(normalizeState(fields, collectState(fields)));
  const activeView = views.find((v) => JSON.stringify(normalizeState(fields, v.state)) === current) ?? null;

  const invalidate = () => qc.invalidateQueries({ queryKey: queryKeys.savedViews.scope(scope) });

  const saveMutation = useMutation({
    mutationFn: async ({ name, existing }: { name: string; existing: SavedView | null }) => {
      const state = collectState(fields);
      if (existing) {
        return (await api.patch<SavedView>(`/saved-views/${existing.id}`, { state })).data;
      }
      return (await api.post<SavedView>('/saved-views', { scope, name, state })).data;
    },
    onSuccess: async (view) => {
      await invalidate();
      setSaveOpen(false);
      setOverwrite(null);
      toast.success(`Ansicht „${view.name}" gespeichert.`);
    },
    onError: (e) => setSaveError(errorMessage(e)),
  });

  const renameMutation = useMutation({
    mutationFn: async ({ view, name }: { view: SavedView; name: string }) =>
      (await api.patch<SavedView>(`/saved-views/${view.id}`, { name })).data,
    onSuccess: async (view) => {
      await invalidate();
      setRenaming(null);
      toast.success(`Ansicht „${view.name}" umbenannt.`);
    },
    onError: (e) => setRenameError(errorMessage(e)),
  });

  const deleteMutation = useMutation({
    mutationFn: async (view: SavedView) => {
      await api.delete(`/saved-views/${view.id}`);
      return view;
    },
    onSuccess: async () => {
      await invalidate();
      setToDelete(null);
      toast.success('Ansicht gelöscht.');
    },
    onError: (e) => setDeleteError(errorMessage(e)),
  });

  /** Ansicht laden; leere Auswahl = alle beschriebenen Filter auf den Standard. */
  const load = (id: string) => {
    const view = views.find((v) => String(v.id) === id);
    applyState(fields, normalizeState(fields, view?.state));
  };

  const submitSave = async () => {
    setSaveError(undefined);
    const name = cleanName(saveName);
    if (!name) {
      setSaveError('Bitte einen Namen angeben.');
      return;
    }
    const existing = views.find((v) => v.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      // Rückfrage: Der Server lehnt denselben Namen mit 409 ab, überschrieben
      // wird nur auf ausdrücklichen Wunsch.
      setOverwrite(existing);
      return;
    }
    try {
      await saveMutation.mutateAsync({ name, existing: null });
    } catch {
      /* Meldung steht in saveError */
    }
  };

  const submitRename = async () => {
    setRenameError(undefined);
    const name = cleanName(renameName);
    if (!name) {
      setRenameError('Bitte einen Namen angeben.');
      return;
    }
    if (!renaming) return;
    try {
      await renameMutation.mutateAsync({ view: renaming, name });
    } catch {
      /* Meldung steht in renameError */
    }
  };

  return (
    <>
      <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
        <TextField
          select
          size="small"
          label="Ansicht"
          value={activeView ? String(activeView.id) : ''}
          onChange={(e) => load(e.target.value)}
          sx={{ minWidth: 190 }}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
          helperText={q.isError ? 'Ansichten nicht geladen' : undefined}
        >
          {/* Ohne gespeicherte Ansichten nur ein Hinweis; sonst setzt die leere
              Auswahl die Filter der Seite zurück. */}
          <MenuItem value="" disabled={views.length === 0}>
            {views.length === 0 ? (
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                Keine Ansicht gespeichert
              </Typography>
            ) : (
              'Ohne Ansicht (Filter zurücksetzen)'
            )}
          </MenuItem>
          {views.map((v) => (
            <MenuItem key={v.id} value={String(v.id)}>
              {v.name}
            </MenuItem>
          ))}
        </TextField>
        <Tooltip title="Aktuelle Filter als Ansicht speichern">
          <IconButton
            size="small"
            aria-label="Aktuelle Filter als Ansicht speichern"
            onClick={() => {
              setSaveName(activeView?.name ?? '');
              setSaveError(undefined);
              setOverwrite(null);
              setSaveOpen(true);
            }}
          >
            <BookmarkAddIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        {activeView && (
          <>
            <Tooltip title="Ansicht umbenennen">
              <IconButton
                size="small"
                aria-label={`Ansicht ${activeView.name} umbenennen`}
                onClick={() => {
                  setRenameName(activeView.name);
                  setRenameError(undefined);
                  setRenaming(activeView);
                }}
              >
                <DriveFileRenameOutlineIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title="Ansicht löschen">
              <IconButton
                size="small"
                color="error"
                aria-label={`Ansicht ${activeView.name} löschen`}
                onClick={() => {
                  setDeleteError(undefined);
                  setToDelete(activeView);
                }}
              >
                <DeleteIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </>
        )}
      </Stack>

      <FormDialog
        open={saveOpen}
        title="Ansicht speichern"
        submitLabel="Speichern"
        onSubmit={submitSave}
        onCancel={() => setSaveOpen(false)}
        loading={saveMutation.isPending}
        error={saveError}
      >
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Die aktuell eingestellten Filter dieser Seite werden unter einem Namen gespeichert und stehen nur Ihnen im
            aktuellen Mandanten zur Verfügung.
          </Typography>
          <TextField
            label="Name"
            fullWidth
            // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins einzige Feld des gerade geöffneten Dialogs
            autoFocus
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 60 } }}
          />
        </Stack>
      </FormDialog>

      <ConfirmDialog
        open={overwrite !== null}
        title="Ansicht überschreiben"
        confirmLabel="Überschreiben"
        message={
          overwrite
            ? `Eine Ansicht „${overwrite.name}" existiert bereits. Mit den aktuellen Filtern überschreiben?`
            : ''
        }
        loading={saveMutation.isPending}
        error={saveError}
        onCancel={() => setOverwrite(null)}
        onConfirm={async () => {
          if (!overwrite) return;
          setSaveError(undefined);
          try {
            await saveMutation.mutateAsync({ name: overwrite.name, existing: overwrite });
          } catch {
            /* Meldung steht in saveError */
          }
        }}
      />

      <FormDialog
        open={renaming !== null}
        title="Ansicht umbenennen"
        submitLabel="Speichern"
        onSubmit={submitRename}
        onCancel={() => setRenaming(null)}
        loading={renameMutation.isPending}
        error={renameError}
      >
        <TextField
          label="Name"
          fullWidth
          // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins einzige Feld des gerade geöffneten Dialogs
          autoFocus
          sx={{ mt: 1 }}
          value={renameName}
          onChange={(e) => setRenameName(e.target.value)}
          slotProps={{ htmlInput: { maxLength: 60 } }}
        />
      </FormDialog>

      <ConfirmDialog
        open={toDelete !== null}
        title="Ansicht löschen"
        confirmLabel="Löschen"
        destructive
        message={toDelete ? `Ansicht „${toDelete.name}" wirklich löschen? Die Filter selbst bleiben erhalten.` : ''}
        loading={deleteMutation.isPending}
        error={deleteError}
        onCancel={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return;
          setDeleteError(undefined);
          try {
            await deleteMutation.mutateAsync(toDelete);
          } catch {
            /* Meldung steht in deleteError */
          }
        }}
      />
    </>
  );
}
