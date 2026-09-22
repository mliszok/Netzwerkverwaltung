import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Box, Checkbox, FormControlLabel, Stack, TextField, Typography } from '@mui/material';
import { api } from '../../api/client';
import { queryKeys } from '../../api/queries';
import { errorMessage } from '../../lib/format';
import { toast } from '../../lib/toast';
import { statusColors } from '../../theme';
import { FormDialog } from '../FormDialog';
import type { BulkUpdateResult } from '../../types';

/** Request-Body von PATCH /vlans/bulk (nur gesetzte Felder werden gesendet). */
interface BulkVlanData {
  color?: string;
  description?: string | null;
}

export interface BulkVlanDialogProps {
  open: boolean;
  onClose: () => void;
  /** Ausgewählte VLAN-IDs (Datenbank-IDs, nicht die VLAN-Nummern). */
  ids: number[];
  /** Nach erfolgreicher Änderung (z. B. Auswahl leeren). */
  onDone?: (result: BulkUpdateResult) => void;
}

/**
 * Sammelaktion für mehrere VLANs in EINEM Request (PATCH /vlans/bulk): Farbe und
 * Beschreibung. Jedes Feld hat den Zustand „unverändert"; nur tatsächlich gesetzte
 * Felder werden gesendet. VLAN-Nummer und Name fehlen bewusst – beide sind je
 * Mandant eindeutig und lassen sich nicht sinnvoll sammelweise setzen.
 *
 * Der Aufrufer setzt beim Öffnen einen neuen `key`, damit das Formular wieder auf
 * „unverändert" steht (kein Zurücksetzen per Effekt nötig).
 */
export function BulkVlanDialog({ open, onClose, ids, onDone }: BulkVlanDialogProps) {
  const qc = useQueryClient();
  const [withColor, setWithColor] = useState(false);
  const [color, setColor] = useState<string>(statusColors.defaultVlan);
  const [withDescription, setWithDescription] = useState(false);
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string>();

  const buildData = (): BulkVlanData => {
    const data: BulkVlanData = {};
    if (withColor) data.color = color;
    if (withDescription) data.description = description.trim() === '' ? null : description.trim();
    return data;
  };
  const hasChange = withColor || withDescription;

  const apply = useMutation({
    mutationFn: async () => (await api.patch<BulkUpdateResult>('/vlans/bulk', { ids, data: buildData() })).data,
    onSuccess: async (result) => {
      // Die VLAN-Farbe steckt eingebettet in Switch-Antworten (Port-Kacheln) und im
      // Dashboard – deshalb nicht nur die VLAN-Schlüssel ungültig machen.
      await Promise.all(
        [queryKeys.vlans.all, queryKeys.vlans.details, queryKeys.switches.details, queryKeys.dashboard.stats].map((k) =>
          qc.invalidateQueries({ queryKey: k }),
        ),
      );
      toast.success(`${result.updated} ${result.updated === 1 ? 'VLAN' : 'VLANs'} aktualisiert.`);
      onDone?.(result);
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const submit = async () => {
    setError(undefined);
    if (ids.length === 0) {
      setError('Keine VLANs ausgewählt.');
      return;
    }
    if (!hasChange) {
      setError('Bitte mindestens ein Feld ändern – alle Felder stehen auf „unverändert".');
      return;
    }
    try {
      await apply.mutateAsync();
    } catch {
      /* Meldung steht in error */
    }
  };

  return (
    <FormDialog
      open={open}
      title={`Sammelbearbeitung – ${ids.length} ${ids.length === 1 ? 'VLAN' : 'VLANs'}`}
      onSubmit={submit}
      onCancel={onClose}
      loading={apply.isPending}
      error={error}
      submitLabel="Anwenden"
    >
      <Stack spacing={2} sx={{ mt: 1 }}>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
          }}
        >
          Die Änderungen werden in einem Schritt auf alle ausgewählten VLANs angewendet. Nicht angehakte Felder bleiben
          unverändert.
        </Typography>

        <FormControlLabel
          control={<Checkbox checked={withColor} onChange={(e) => setWithColor(e.target.checked)} />}
          label="Farbe setzen"
        />
        {withColor && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <TextField
              label="Farbe"
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              sx={{ width: 80 }}
            />
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              {color}
            </Typography>
          </Box>
        )}

        <FormControlLabel
          control={<Checkbox checked={withDescription} onChange={(e) => setWithDescription(e.target.checked)} />}
          label="Beschreibung setzen"
        />
        {withDescription && (
          <TextField
            size="small"
            fullWidth
            label="Beschreibung"
            value={description}
            helperText="Leer lassen, um die Beschreibung aller ausgewählten VLANs zu löschen."
            onChange={(e) => setDescription(e.target.value)}
          />
        )}
      </Stack>
    </FormDialog>
  );
}
