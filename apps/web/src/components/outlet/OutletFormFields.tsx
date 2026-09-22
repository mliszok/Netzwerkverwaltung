/* eslint-disable react-refresh/only-export-components -- Formular-/Hilfsfunktionen gehören fachlich zur Komponente; Fast Refresh lädt diese Datei dann vollständig neu. */
import { FormControlLabel, Stack, Switch, TextField } from '@mui/material';
import { numberOrNull } from '../../lib/useCrudDialog';
import { RoomPicker } from '../RoomPicker';
import type { Outlet, Room } from '../../types';

/** Formularzustand des Datendosen-Dialogs (Liste und Detailseite teilen ihn). */
export interface OutletForm {
  label: string;
  roomId: string;
  description: string;
  defective: boolean;
}

export const EMPTY_OUTLET_FORM: OutletForm = { label: '', roomId: '', description: '', defective: false };

export function outletToForm(o: Outlet): OutletForm {
  return {
    label: o.label,
    roomId: o.roomId != null ? String(o.roomId) : '',
    description: o.description ?? '',
    defective: o.defective,
  };
}

/** Request-Body; leere Beschreibung wird von `normalizePayload` zu null (Feld leeren). */
export function outletToPayload(f: OutletForm, editing: Outlet | null): Record<string, unknown> {
  return {
    label: f.label,
    // Beim Anlegen ohne Raum das Feld weglassen (Server-Default), beim Bearbeiten null = Raum entfernen.
    roomId: f.roomId.trim() === '' ? (editing ? null : undefined) : numberOrNull(f.roomId),
    description: f.description,
    ...(editing ? { defective: f.defective } : {}),
  };
}

export function validateOutletForm(f: OutletForm): string | null {
  if (!f.label.trim()) return 'Bezeichnung ist erforderlich.';
  return null;
}

/**
 * Felder einer einzelnen Datendose: Raum (mit „Raum anlegen"), Bezeichnung,
 * Beschreibung und – nur beim Bearbeiten – der Defekt-Schalter.
 */
export function OutletFormFields({
  form,
  patch,
  isEdit,
  rooms,
  allowCreateRoom = false,
}: {
  form: OutletForm;
  patch: (fields: Partial<OutletForm>) => void;
  isEdit: boolean;
  rooms: Room[];
  allowCreateRoom?: boolean;
}) {
  return (
    <Stack spacing={2} sx={{ mt: 1 }}>
      <RoomPicker
        rooms={rooms}
        value={form.roomId}
        onChange={(roomId) => patch({ roomId })}
        allowCreate={allowCreateRoom}
      />
      <TextField
        label="Bezeichnung"
        value={form.label}
        required
        fullWidth
        // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins erste Feld des gerade geöffneten Dialogs
        autoFocus
        onChange={(e) => patch({ label: e.target.value })}
      />
      <TextField
        label="Beschreibung"
        value={form.description}
        multiline
        minRows={2}
        fullWidth
        onChange={(e) => patch({ description: e.target.value })}
      />
      {/* „Defekt" nur beim Bearbeiten – neue Datendosen sind nicht defekt; der
          Status wird sonst über den Schnell-Umschalter in der Liste gesetzt. */}
      {isEdit && (
        <FormControlLabel
          control={
            <Switch color="error" checked={form.defective} onChange={(e) => patch({ defective: e.target.checked })} />
          }
          label="Als defekt markiert"
        />
      )}
    </Stack>
  );
}
