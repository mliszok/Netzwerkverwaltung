import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Checkbox,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { api } from '../../api/client';
import { errorMessage } from '../../lib/format';
import { toast } from '../../lib/toast';
import { FormDialog } from '../FormDialog';
import type { PortMedium, PortMode, Vlan } from '../../types';
import { switchInvalidationKeys } from './portUtils';

/** Antwort von PATCH /ports/bulk. */
interface BulkPortsResult {
  updated: number;
  ids: number[];
}

/** Request-Body von PATCH /ports/bulk (nur gesetzte Felder werden gesendet). */
interface BulkPortData {
  vlanId?: number | null;
  taggedVlanIds?: number[];
  mode?: PortMode;
  description?: string | null;
  medium?: PortMedium;
}

export interface BulkPortDialogProps {
  open: boolean;
  onClose: () => void;
  switchId: number;
  /** Ausgewählte Port-IDs. */
  ids: number[];
  vlans: Vlan[];
  /** Anschlussart (Kupfer/SFP) anbieten – nicht bei der SD-RED. */
  allowMedium: boolean;
  /** Nach erfolgreicher Änderung (z. B. Auswahl leeren). */
  onDone?: (result: BulkPortsResult) => void;
}

type Keep = 'keep';
const KEEP: Keep = 'keep';

const vlanLabel = (v: Vlan) => `VLAN ${v.vlanId} – ${v.name}`;

/**
 * Sammelaktion für mehrere Ports in EINEM Request (PATCH /ports/bulk):
 * VLAN, getaggte VLANs, Modus, Beschreibung, Anschlussart. Jedes Feld hat den
 * Zustand „unverändert"; nur tatsächlich gesetzte Felder werden gesendet.
 */
export function BulkPortDialog({ open, onClose, switchId, ids, vlans, allowMedium, onDone }: BulkPortDialogProps) {
  const qc = useQueryClient();
  const [vlanId, setVlanId] = useState<Keep | '' | number>(KEEP);
  const [setTagged, setSetTagged] = useState(false);
  const [taggedIds, setTaggedIds] = useState<number[]>([]);
  const [mode, setMode] = useState<Keep | PortMode>(KEEP);
  const [withDescription, setWithDescription] = useState(false);
  const [description, setDescription] = useState('');
  const [medium, setMedium] = useState<Keep | PortMedium>(KEEP);
  const [error, setError] = useState<string>();

  // Beim Öffnen alles auf „unverändert" zurücksetzen.
  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Formular beim Öffnen zurücksetzen; der Dialog bleibt gemountet
    setVlanId(KEEP);
    setSetTagged(false);
    setTaggedIds([]);
    setMode(KEEP);
    setWithDescription(false);
    setDescription('');
    setMedium(KEEP);
    setError(undefined);
  }, [open]);

  const buildData = (): BulkPortData => {
    const data: BulkPortData = {};
    if (vlanId !== KEEP) data.vlanId = vlanId === '' ? null : vlanId;
    if (setTagged) data.taggedVlanIds = taggedIds;
    if (mode !== KEEP) data.mode = mode;
    if (withDescription) data.description = description.trim() === '' ? null : description.trim();
    if (allowMedium && medium !== KEEP) data.medium = medium;
    return data;
  };
  const hasChange = Object.keys(buildData()).length > 0;

  const apply = useMutation({
    mutationFn: async () => (await api.patch<BulkPortsResult>('/ports/bulk', { ids, data: buildData() })).data,
    onSuccess: async (result) => {
      await Promise.all(switchInvalidationKeys(switchId).map((k) => qc.invalidateQueries({ queryKey: k })));
      toast.success(`${result.updated} ${result.updated === 1 ? 'Port' : 'Ports'} aktualisiert.`);
      onDone?.(result);
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const submit = async () => {
    setError(undefined);
    if (ids.length === 0) {
      setError('Keine Ports ausgewählt.');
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
      title={`${ids.length} ${ids.length === 1 ? 'Port' : 'Ports'} bearbeiten`}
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
          Die Änderungen werden in einem Schritt auf alle ausgewählten Ports angewendet. Felder auf „unverändert"
          bleiben, wie sie sind.
        </Typography>

        <FormControl size="small" fullWidth>
          <InputLabel id="bulk-vlan-label">VLAN (untagged/Access)</InputLabel>
          {/* Typ ausdruecklich angeben: MUI 9 leitet ihn sonst nur aus dem Wert ab. */}
          <Select<Keep | '' | number>
            labelId="bulk-vlan-label"
            label="VLAN (untagged/Access)"
            value={vlanId}
            onChange={(e) => {
              const v = e.target.value;
              setVlanId(v === KEEP ? KEEP : v === '' ? '' : Number(v));
            }}
          >
            <MenuItem value={KEEP}>
              <em>unverändert</em>
            </MenuItem>
            <MenuItem value="">
              <em>kein VLAN</em>
            </MenuItem>
            {vlans.map((v) => (
              <MenuItem key={v.id} value={v.id}>
                {vlanLabel(v)}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        <FormControlLabel
          control={<Checkbox checked={setTagged} onChange={(e) => setSetTagged(e.target.checked)} />}
          label="Getaggte VLANs setzen (ersetzt die bisherige Liste)"
        />
        {setTagged && (
          <FormControl size="small" fullWidth>
            <InputLabel id="bulk-tagged-label">Getaggte VLANs</InputLabel>
            <Select
              labelId="bulk-tagged-label"
              multiple
              label="Getaggte VLANs"
              value={taggedIds}
              onChange={(e) => {
                const val = e.target.value;
                setTaggedIds((typeof val === 'string' ? val.split(',').map(Number) : val) as number[]);
              }}
              renderValue={(sel) =>
                (sel as number[])
                  .map((id) => {
                    const v = vlans.find((x) => x.id === id);
                    return v ? vlanLabel(v) : String(id);
                  })
                  .join(', ') || 'keine (Liste leeren)'
              }
              displayEmpty
            >
              {vlans.map((v) => (
                <MenuItem key={v.id} value={v.id}>
                  {vlanLabel(v)}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}

        <FormControl size="small" fullWidth>
          <InputLabel id="bulk-mode-label">Modus</InputLabel>
          <Select
            labelId="bulk-mode-label"
            label="Modus"
            value={mode}
            onChange={(e) => setMode(e.target.value as Keep | PortMode)}
          >
            <MenuItem value={KEEP}>
              <em>unverändert</em>
            </MenuItem>
            <MenuItem value="ACCESS">Access</MenuItem>
            <MenuItem value="TRUNK">Trunk/Uplink</MenuItem>
          </Select>
        </FormControl>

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
            helperText="Leer lassen, um die Beschreibung aller ausgewählten Ports zu löschen."
            onChange={(e) => setDescription(e.target.value)}
          />
        )}

        {allowMedium && (
          <FormControl size="small" fullWidth>
            <InputLabel id="bulk-medium-label">Anschlussart</InputLabel>
            <Select
              labelId="bulk-medium-label"
              label="Anschlussart"
              value={medium}
              onChange={(e) => setMedium(e.target.value as Keep | PortMedium)}
            >
              <MenuItem value={KEEP}>
                <em>unverändert</em>
              </MenuItem>
              <MenuItem value="COPPER">Kupfer (RJ45)</MenuItem>
              <MenuItem value="SFP">SFP (Glasfaser/DAC)</MenuItem>
            </Select>
          </FormControl>
        )}
      </Stack>
    </FormDialog>
  );
}
