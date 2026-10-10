import { useCallback, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { api } from '../api/client';
import { errorMessage } from './format';
import { toast } from './toast';

/**
 * Einheitliches CRUD-Gerüst für Listen-Seiten mit Anlege-/Bearbeiten-Dialog
 * (FormDialog) und Lösch-Bestätigung (ConfirmDialog). Ersetzt das bisher pro Seite
 * kopierte `editing/form/formError/toDelete`-Muster.
 *
 * Payload-Semantik (`normalizePayload`): Strings werden getrimmt, leere Strings
 * werden zu `null` gesendet (Feld leeren!), `undefined` lässt ein Feld weg
 * (Server-Default). Zahlen/Booleans/Arrays/Objekte bleiben unverändert.
 *
 * Beispiel:
 *   const crud = useCrudDialog<Vlan, VlanForm>({
 *     endpoint: '/vlans',
 *     invalidate: [queryKeys.vlans.all],
 *     empty: EMPTY,
 *     toForm: (v) => ({ vlanId: String(v.vlanId), name: v.name, color: v.color, description: v.description ?? '' }),
 *     toPayload: (f) => ({ vlanId: Number(f.vlanId), name: f.name, color: f.color, description: f.description }),
 *     validate: (f) => (!f.name.trim() ? 'Name ist erforderlich.' : null),
 *     entityLabel: 'VLAN',
 *   });
 *   <Button onClick={() => crud.open()}>Neu</Button>
 *   <FormDialog {...crud.dialogProps} title={crud.isEdit ? 'VLAN bearbeiten' : 'Neues VLAN'}>…</FormDialog>
 *   <ConfirmDialog {...crud.confirmProps} title="VLAN löschen" message={…} />
 */

export interface CrudDialogOptions<TEntity extends { id: number }, TForm extends object, TResult = unknown> {
  /** REST-Basis (z. B. '/vlans') oder Funktion, falls der Pfad vom Objekt abhängt. */
  endpoint: string | ((info: { entity: TEntity | null; form: TForm | null }) => string);
  /** Query-Keys (Präfixe), die nach Speichern/Löschen invalidiert werden. */
  invalidate: QueryKey | QueryKey[];
  /** Leeres Formular für „Neu". */
  empty: TForm;
  /** Objekt → Formular (für „Bearbeiten"). */
  toForm: (entity: TEntity) => TForm;
  /** Formular → Request-Body. Leere Strings werden anschließend zu `null` normalisiert. */
  toPayload: (form: TForm, info: { editing: TEntity | null }) => Record<string, unknown>;
  /** Fachliche Prüfung vor dem Senden; Rückgabe = Fehlermeldung (oder null/undefined = ok). */
  validate?: (form: TForm, info: { editing: TEntity | null }) => string | null | undefined;
  /** Bezeichnung für Erfolgs-Toasts („VLAN gespeichert"). Ohne Angabe kein Toast. */
  entityLabel?: string;
  /** HTTP-Methode beim Bearbeiten (Standard PATCH). */
  updateMethod?: 'patch' | 'put';
  /** Nach erfolgreichem Speichern (z. B. Zweig aufklappen, Navigation). */
  onSaved?: (result: TResult, info: { mode: 'create' | 'edit'; form: TForm; editing: TEntity | null }) => void;
  /** Nach erfolgreichem Löschen. */
  onDeleted?: (entity: TEntity) => void;
  /** Toast beim Speichern unterdrücken (z. B. weil die Seite selbst meldet). */
  silent?: boolean;
}

export interface CrudDialog<TEntity extends { id: number }, TForm extends object> {
  /** Dialog offen? */
  dialogOpen: boolean;
  /** Bearbeitetes Objekt (null = Anlegen). */
  editing: TEntity | null;
  isEdit: boolean;
  form: TForm;
  setForm: Dispatch<SetStateAction<TForm>>;
  /** Einzelne Felder setzen: `patch({ name: 'x' })`. */
  patch: (fields: Partial<TForm>) => void;
  error: string | undefined;
  setError: (msg: string | undefined) => void;
  isSaving: boolean;
  /** „Neu"-Dialog öffnen, optional mit Vorbelegung (z. B. Raum aus URL-Parameter). */
  open: (initial?: Partial<TForm>) => void;
  /** „Bearbeiten"-Dialog öffnen. */
  openEdit: (entity: TEntity) => void;
  close: () => void;
  /** Validieren + speichern; Fehler landen in `error`, der Dialog bleibt offen. */
  submit: () => Promise<void>;
  /** Props für <FormDialog {...dialogProps} title=…>. */
  dialogProps: { open: boolean; onSubmit: () => Promise<void>; onCancel: () => void; loading: boolean; error?: string; dirty: boolean };

  /** Lösch-Bestätigung. */
  toDelete: TEntity | null;
  askRemove: (entity: TEntity) => void;
  cancelRemove: () => void;
  confirmRemove: () => Promise<void>;
  /** Direkt löschen (ohne Bestätigungsdialog), z. B. aus einem Detail-Dialog. */
  remove: (entity: TEntity) => Promise<void>;
  deleteError: string | undefined;
  isDeleting: boolean;
  /** Props für <ConfirmDialog {...confirmProps} title=… message=…>. */
  confirmProps: {
    open: boolean;
    onConfirm: () => Promise<void>;
    onCancel: () => void;
    loading: boolean;
    error?: string;
    destructive: true;
  };
}

/** `'' → null`, Strings getrimmt, `undefined` bleibt weg. Nur oberste Ebene. */
export function normalizePayload<T extends Record<string, unknown>>(payload: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (v === undefined) continue;
    if (typeof v === 'string') {
      const t = v.trim();
      out[k] = t === '' ? null : t;
    } else {
      out[k] = v;
    }
  }
  return out as T;
}

/** Hilfen für toPayload: '' → null bzw. Number; `undefined` wenn das Feld weggelassen werden soll. */
export const emptyToNull = (v: string | null | undefined): string | null => {
  const t = (v ?? '').trim();
  return t === '' ? null : t;
};
export const emptyToUndefined = (v: string | null | undefined): string | undefined => {
  const t = (v ?? '').trim();
  return t === '' ? undefined : t;
};
export const numberOrNull = (v: string | null | undefined): number | null => {
  const t = (v ?? '').trim();
  return t === '' ? null : Number(t);
};
export const numberOrUndefined = (v: string | null | undefined): number | undefined => {
  const t = (v ?? '').trim();
  return t === '' ? undefined : Number(t);
};

export function useCrudDialog<TEntity extends { id: number }, TForm extends object, TResult = unknown>(
  options: CrudDialogOptions<TEntity, TForm, TResult>,
): CrudDialog<TEntity, TForm> {
  const qc = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<TEntity | null>(null);
  const [form, setForm] = useState<TForm>(options.empty);
  const [initialForm, setInitialForm] = useState<TForm>(options.empty);
  const [error, setError] = useState<string>();
  const [toDelete, setToDelete] = useState<TEntity | null>(null);
  const [deleteError, setDeleteError] = useState<string>();

  const keys = useMemo<QueryKey[]>(() => {
    const inv = options.invalidate;
    // Ein einzelner Key ist ein Array aus Primitiven; eine Liste von Keys ein Array aus Arrays.
    return Array.isArray(inv) && inv.length > 0 && Array.isArray(inv[0]) ? (inv as QueryKey[]) : [inv as QueryKey];
  }, [options.invalidate]);

  const invalidateAll = useCallback(
    () => Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: k }))),
    [qc, keys],
  );

  const endpointFor = (info: { entity: TEntity | null; form: TForm | null }) =>
    typeof options.endpoint === 'function' ? options.endpoint(info) : options.endpoint;

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = normalizePayload(options.toPayload(form, { editing }));
      const base = endpointFor({ entity: editing, form });
      if (editing) {
        const method = options.updateMethod ?? 'patch';
        const version = (editing as TEntity & { updatedAt?: string }).updatedAt;
        const guarded = version && ['/devices', '/ports', '/patchplans'].includes(base) ? { ...payload, expectedUpdatedAt: version } : payload;
        return (await api[method]<TResult>(`${base}/${editing.id}`, guarded)).data;
      }
      return (await api.post<TResult>(base, payload)).data;
    },
    onSuccess: async (result) => {
      await invalidateAll();
      const mode = editing ? 'edit' : 'create';
      if (options.entityLabel && !options.silent) {
        toast.success(`${options.entityLabel} ${mode === 'create' ? 'angelegt' : 'gespeichert'}.`);
      }
      options.onSaved?.(result, { mode, form, editing });
      setDialogOpen(false);
      setEditing(null);
    },
    // Fehler inline im Dialog anzeigen (kein globaler Toast, s. MutationCache in main.tsx).
    onError: (e) => setError(errorMessage(e)),
  });

  const deleteMutation = useMutation({
    mutationFn: async (entity: TEntity) => {
      await api.delete(`${endpointFor({ entity, form: null })}/${entity.id}`);
      return entity;
    },
    onSuccess: async (entity) => {
      await invalidateAll();
      if (options.entityLabel && !options.silent) toast.success(`${options.entityLabel} gelöscht.`);
      options.onDeleted?.(entity);
      setToDelete(null);
    },
    onError: (e) => setDeleteError(errorMessage(e)),
  });

  const open = useCallback(
    (initial?: Partial<TForm>) => {
      setForm({ ...options.empty, ...(initial ?? {}) });
      setInitialForm({ ...options.empty, ...(initial ?? {}) });
      setError(undefined);
      setEditing(null);
      setDialogOpen(true);
    },
    [options.empty],
  );

  const toForm = options.toForm;
  const openEdit = useCallback(
    (entity: TEntity) => {
      setForm(toForm(entity));
      setInitialForm(toForm(entity));
      setError(undefined);
      setEditing(entity);
      setDialogOpen(true);
    },
    [toForm],
  );

  const close = useCallback(() => {
    setDialogOpen(false);
    setEditing(null);
  }, []);

  const submit = useCallback(async () => {
    setError(undefined);
    const msg = options.validate?.(form, { editing });
    if (msg) {
      setError(msg);
      return;
    }
    try {
      await saveMutation.mutateAsync();
    } catch {
      // Fehler ist bereits über onError in `error` gelandet; Dialog bleibt offen.
    }
  }, [form, editing, options, saveMutation]);

  const remove = useCallback(
    async (entity: TEntity) => {
      setDeleteError(undefined);
      try {
        await deleteMutation.mutateAsync(entity);
      } catch {
        // s. o. – Meldung steht in deleteError.
      }
    },
    [deleteMutation],
  );

  const confirmRemove = useCallback(async () => {
    if (toDelete) await remove(toDelete);
  }, [toDelete, remove]);

  const patch = useCallback((fields: Partial<TForm>) => setForm((f) => ({ ...f, ...fields })), []);

  return {
    dialogOpen,
    editing,
    isEdit: editing != null,
    form,
    setForm,
    patch,
    error,
    setError,
    isSaving: saveMutation.isPending,
    open,
    openEdit,
    close,
    submit,
    dialogProps: { open: dialogOpen, onSubmit: submit, onCancel: close, loading: saveMutation.isPending, error, dirty: JSON.stringify(form) !== JSON.stringify(initialForm) },
    toDelete,
    askRemove: (entity) => {
      setDeleteError(undefined);
      setToDelete(entity);
    },
    cancelRemove: () => setToDelete(null),
    confirmRemove,
    remove,
    deleteError,
    isDeleting: deleteMutation.isPending,
    confirmProps: {
      open: toDelete != null,
      onConfirm: confirmRemove,
      onCancel: () => setToDelete(null),
      loading: deleteMutation.isPending,
      error: deleteError,
      destructive: true,
    },
  };
}
