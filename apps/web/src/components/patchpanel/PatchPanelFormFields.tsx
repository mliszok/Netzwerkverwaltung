/* eslint-disable react-refresh/only-export-components -- Formular-/Hilfsfunktionen gehören fachlich zur Komponente; Fast Refresh lädt diese Datei dann vollständig neu. */
import { useMemo } from 'react';
import { Alert, Box, Divider, MenuItem, Stack, TextField } from '@mui/material';
import { useSites } from '../../api/queries';
import { numberOrNull, numberOrUndefined } from '../../lib/useCrudDialog';
import { matchesSite } from '../../lib/location';
import { EntitySelect } from '../EntitySelect';
import { PanelOutletFields, type PanelOutletInput } from '../PanelOutletFields';
import { RackPositionField } from './RackPositionField';
import type { Outlet, PatchPanel, PatchPanelMedium, Rack, Room } from '../../types';

/** Formularzustand des Patchfeld-Dialogs (Liste und Detailseite teilen ihn). */
export interface PanelForm {
  /** Standort nur zur Vorfilterung von Rack/Räumen/Dosen im Dialog (kein API-Feld). */
  siteId: string;
  name: string;
  description: string;
  medium: PatchPanelMedium;
  rackId: string;
  rackPosition: string;
  rackUnits: string;
  portCount: string;
}

export const EMPTY_PANEL_FORM: PanelForm = {
  siteId: '',
  name: '',
  description: '',
  medium: 'COPPER',
  rackId: '',
  rackPosition: '',
  rackUnits: '1',
  portCount: '24',
};

export function panelToForm(p: PatchPanel): PanelForm {
  return {
    siteId: p.rack?.room?.floor?.building?.site?.id != null ? String(p.rack.room.floor.building.site.id) : '',
    name: p.name,
    description: p.description ?? '',
    medium: p.medium ?? 'COPPER',
    rackId: p.rackId != null ? String(p.rackId) : '',
    rackPosition: p.rackPosition != null ? String(p.rackPosition) : '',
    rackUnits: String(p.rackUnits ?? 1),
    portCount: String(p.portCount),
  };
}

/**
 * Request-Body: beim Anlegen werden leere Zahlenfelder weggelassen (Server-
 * Default), beim Bearbeiten als `null` gesendet (Feld leeren). Beschreibung ''
 * wird von `normalizePayload` zu null. `outlets` nur beim Anlegen.
 */
export function panelToPayload(
  f: PanelForm,
  editing: PatchPanel | null,
  outlets: PanelOutletInput[] = [],
): Record<string, unknown> {
  const num = editing ? numberOrNull : numberOrUndefined;
  const payload: Record<string, unknown> = {
    name: f.name,
    description: f.description,
    medium: f.medium,
    rackId: num(f.rackId),
    rackPosition: f.rackId.trim() === '' ? (editing ? null : undefined) : num(f.rackPosition),
    rackUnits: numberOrUndefined(f.rackUnits),
    portCount: numberOrUndefined(f.portCount),
  };
  if (!editing && outlets.length) payload.outlets = outlets;
  return payload;
}

export function validatePanelForm(f: PanelForm): string | null {
  if (!f.name.trim()) return 'Name ist erforderlich.';
  const pc = Number(f.portCount);
  if (f.portCount.trim() === '' || !Number.isInteger(pc) || pc < 1 || pc > 512)
    return 'Port-Anzahl muss zwischen 1 und 512 liegen.';
  const ru = Number(f.rackUnits);
  if (f.rackUnits.trim() !== '' && (!Number.isInteger(ru) || ru < 1))
    return 'Höhe (HE) muss eine positive ganze Zahl sein.';
  return null;
}

/**
 * Felder des Patchfeld-Dialogs: Standort (Vorfilter), Stammdaten, Rack mit
 * freien Positionen, Port-Anzahl und – nur beim Anlegen – Datendosen je Port.
 * Ein im Rack montiertes Patchfeld kann das Rack hier nicht wechseln
 * („verbaut"-Schutz der API) – dafür gibt es „Aus Rack entfernen".
 */
export function PatchPanelFormFields({
  form,
  patch,
  editing,
  racks,
  rooms,
  outlets,
  canWrite,
  onOutletsChange,
  section,
}: {
  form: PanelForm;
  patch: (fields: Partial<PanelForm>) => void;
  editing: PatchPanel | null;
  racks: Rack[];
  rooms: Room[];
  outlets: Outlet[];
  canWrite: boolean;
  onOutletsChange: (outlets: PanelOutletInput[]) => void;
  section?: 'details' | 'placement';
}) {
  const { data: sites } = useSites();
  const siteId = form.siteId === '' ? null : Number(form.siteId);
  const dialogRacks = useMemo(() => racks.filter((r) => matchesSite(r.room, siteId)), [racks, siteId]);
  const dialogRooms = useMemo(() => rooms.filter((r) => matchesSite(r, siteId)), [rooms, siteId]);
  const dialogOutlets = useMemo(() => outlets.filter((o) => matchesSite(o.room, siteId)), [outlets, siteId]);
  const rackOptions = useMemo(
    () =>
      dialogRacks.map((r) => ({
        id: r.id,
        label: r.name,
        sub: [r.room?.floor?.building?.site?.name, r.room?.name].filter(Boolean).join(' · ') || undefined,
      })),
    [dialogRacks],
  );
  const mounted = editing != null && editing.rackPosition != null && editing.rackId != null;
  const rackId = form.rackId === '' ? null : Number(form.rackId);

  return (
    <Stack spacing={2} sx={{ mt: 1 }}>
      <Box sx={{ display: section === 'placement' ? 'none' : 'contents' }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            label="Name"
            value={form.name}
            required
            fullWidth
            // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins erste Feld des gerade geöffneten Dialogs
            autoFocus={!section}
            onChange={(e) => patch({ name: e.target.value })}
          />
          <TextField
            select
            label="Typ"
            value={form.medium}
            sx={{ minWidth: { sm: 150 } }}
            onChange={(e) => patch({ medium: e.target.value as PatchPanelMedium })}
          >
            <MenuItem value="COPPER">Kupfer</MenuItem>
            <MenuItem value="FIBER">Glasfaser</MenuItem>
          </TextField>
        </Stack>
        <TextField
          label="Beschreibung"
          value={form.description}
          multiline
          minRows={2}
          fullWidth
          onChange={(e) => patch({ description: e.target.value })}
        />
      </Box>
      <Box sx={{ display: section === 'details' ? 'none' : 'contents' }}>
        <Divider textAlign="left">Einbau</Divider>
        {mounted && (
          <Alert severity="info">
            Das Patchfeld ist im Rack „{editing?.rack?.name}" auf Position {editing?.rackPosition} verbaut. Zum Wechseln
            des Racks zuerst „Aus Rack entfernen" verwenden; die Position im selben Rack kann hier geändert werden.
          </Alert>
        )}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            select
            label="Standort"
            value={form.siteId}
            fullWidth
            disabled={mounted}
            helperText="Filtert Racks, Räume und Datendosen"
            onChange={(e) => patch({ siteId: e.target.value, rackId: '', rackPosition: '' })}
          >
            <MenuItem value="">Alle Standorte</MenuItem>
            {sites?.map((s) => (
              <MenuItem key={s.id} value={String(s.id)}>
                {s.name}
              </MenuItem>
            ))}
          </TextField>
          <EntitySelect
            label="Rack"
            size="medium"
            value={rackId ?? ''}
            disabled={mounted}
            onChange={(id) => patch({ rackId: id === '' ? '' : String(id), rackPosition: '' })}
            options={rackOptions}
            placeholder="Rack suchen …"
          />
        </Stack>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            label="Höhe (HE)"
            type="number"
            value={form.rackUnits}
            fullWidth
            onChange={(e) => patch({ rackUnits: e.target.value })}
            slotProps={{
              htmlInput: { min: 1 },
            }}
          />
          <RackPositionField
            suggest={section === 'placement' && !editing}
            rackId={rackId}
            units={Number(form.rackUnits) || 1}
            value={form.rackPosition}
            onChange={(rackPosition) => patch({ rackPosition })}
            currentPosition={editing?.rackId === rackId ? editing?.rackPosition : null}
          />
        </Stack>
      </Box>
      <Box sx={{ display: section === 'placement' ? 'none' : 'contents' }}>
        <Divider textAlign="left">Ports</Divider>
        <TextField
          label="Port-Anzahl"
          type="number"
          value={form.portCount}
          fullWidth
          required
          helperText={
            editing
              ? 'Erhöhen legt neue Ports an, Verringern entfernt nur freie Ports am Ende'
              : 'Legt die Ports beim Anlegen an'
          }
          onChange={(e) => patch({ portCount: e.target.value })}
          slotProps={{
            htmlInput: { min: 1, max: 512 },
          }}
        />
      </Box>
      {!editing && (
        <Box sx={{ display: section === 'details' ? 'none' : 'contents' }}>
          <>
            <Divider textAlign="left">Datendosen</Divider>
            <PanelOutletFields
              portCount={Number(form.portCount) || 0}
              rooms={dialogRooms}
              outlets={dialogOutlets}
              allowCreateRoom={canWrite}
              onChange={onOutletsChange}
            />
          </>
        </Box>
      )}
    </Stack>
  );
}
