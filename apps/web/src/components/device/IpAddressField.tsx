import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Box,
  Button,
  CircularProgress,
  InputAdornment,
  ListItemText,
  Menu,
  MenuItem,
  TextField,
  Typography,
} from '@mui/material';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import { api } from '../../api/client';
import { queryKeys, useSubnets } from '../../api/queries';
import { errorMessage } from '../../lib/format';
import { toast } from '../../lib/toast';
import type { IpamLookup } from '../../types';

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

/** Kleiner Debounce-Hook (entprellt die Live-Prüfung beim Tippen). */
function useDebounced<T>(value: T, delayMs: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), delayMs);
    return () => clearTimeout(t);
  }, [value, delayMs]);
  return v;
}

const conflictKindLabel: Record<IpamLookup['conflicts'][number]['kind'], string> = {
  device: 'Gerät',
  switch: 'Netzwerkknoten',
  rackdevice: 'Infrastruktur / Rack-Gerät',
  reservation: 'Reservierung',
};

export interface IpAddressFieldProps {
  value: string;
  onChange: (ip: string) => void;
  /** Eigenes Gerät beim Bearbeiten aus der Konfliktprüfung ausnehmen. */
  excludeDeviceId?: number;
  label?: string;
  disabled?: boolean;
  fullWidth?: boolean;
  /** Fehlertext von außen (überlagert die Live-Hinweise). */
  error?: string;
}

/**
 * IP-Feld mit Live-Prüfung über `GET /ipam/lookup?ip=&excludeDeviceId=` (entprellt):
 * zeigt das erkannte Subnetz und belegte Adressen (Konflikte) als Warnung.
 * „Nächste freie": wählt das erkannte Subnetz (oder eines aus der Liste) und holt
 * `GET /subnets/:id/next-free`.
 */
export function IpAddressField({
  value,
  onChange,
  excludeDeviceId,
  label = 'IP-Adresse',
  disabled = false,
  fullWidth = true,
  error,
}: IpAddressFieldProps) {
  const trimmed = value.trim();
  const debounced = useDebounced(trimmed, 400);
  const valid = IPV4.test(debounced);
  const { data: subnets } = useSubnets();
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [fetching, setFetching] = useState(false);

  const lookup = useQuery({
    queryKey: queryKeys.ipam.lookup(debounced, excludeDeviceId),
    queryFn: async () =>
      (
        await api.get<IpamLookup>('/ipam/lookup', {
          params: { ip: debounced, excludeDeviceId: excludeDeviceId ?? undefined },
        })
      ).data,
    enabled: valid && !disabled,
    staleTime: 10_000,
  });

  // Tippvorgang läuft (entprellter Wert hinkt nach) → keine veralteten Hinweise anzeigen.
  const pending = trimmed !== debounced;
  const result = !pending && valid ? lookup.data : undefined;
  const conflicts = useMemo(() => result?.conflicts ?? [], [result]);

  const helper = useMemo(() => {
    if (error) return { text: error, severity: 'error' as const };
    if (trimmed === '') return { text: 'Optional. IPv4, z. B. 192.168.10.50', severity: 'info' as const };
    if (!pending && !valid) return { text: 'Keine gültige IPv4-Adresse.', severity: 'error' as const };
    if (pending || lookup.isFetching) return { text: 'Prüfe …', severity: 'info' as const };
    if (lookup.isError)
      return { text: `Prüfung nicht möglich: ${errorMessage(lookup.error)}`, severity: 'info' as const };
    if (!result) return { text: ' ', severity: 'info' as const };
    const parts: string[] = [];
    parts.push(
      result.subnet ? `Subnetz: ${result.subnet.name} (${result.subnet.cidr})` : 'Kein Subnetz im IPAM erkannt',
    );
    if (conflicts.length > 0) {
      parts.push(`Bereits vergeben: ${conflicts.map((c) => `${c.name} (${conflictKindLabel[c.kind]})`).join(', ')}`);
    }
    return { text: parts.join(' · '), severity: conflicts.length > 0 ? ('warning' as const) : ('success' as const) };
  }, [error, trimmed, pending, valid, lookup.isFetching, lookup.isError, lookup.error, result, conflicts]);

  const helperColor =
    helper.severity === 'error'
      ? 'error.main'
      : helper.severity === 'warning'
        ? 'warning.main'
        : helper.severity === 'success'
          ? 'success.main'
          : 'text.secondary';

  const detectedId = result?.subnet?.id ?? null;
  const sortedSubnets = useMemo(() => {
    const list = [...(subnets ?? [])];
    // Erkanntes Subnetz zuerst.
    list.sort((a, b) => (a.id === detectedId ? -1 : b.id === detectedId ? 1 : a.name.localeCompare(b.name)));
    return list;
  }, [subnets, detectedId]);

  const fetchNextFree = async (subnetId: number) => {
    setMenuAnchor(null);
    setFetching(true);
    try {
      const { data } = await api.get<{ ip: string | null }>(`/subnets/${subnetId}/next-free`);
      if (data.ip) onChange(data.ip);
      else toast.warning('In diesem Subnetz ist keine Adresse mehr frei.');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setFetching(false);
    }
  };

  const openPicker = (anchor: HTMLElement) => {
    // Erkanntes Subnetz → direkt holen; sonst Auswahl anbieten.
    if (detectedId != null) {
      void fetchNextFree(detectedId);
      return;
    }
    if ((subnets?.length ?? 0) === 0) {
      toast.info('Noch keine Subnetze im IPAM angelegt.');
      return;
    }
    setMenuAnchor(anchor);
  };

  return (
    <Box sx={{ width: fullWidth ? '100%' : undefined }}>
      <TextField
        label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        fullWidth={fullWidth}
        error={helper.severity === 'error'}
        slotProps={{
          input: {
            endAdornment: (
              <InputAdornment position="end">
                {(lookup.isFetching && valid) || fetching ? (
                  <CircularProgress size={16} sx={{ mr: 1 }} aria-label="Prüfe IP-Adresse" />
                ) : null}
                <Button
                  size="small"
                  startIcon={<AutoFixHighIcon fontSize="small" />}
                  disabled={disabled || fetching}
                  onClick={(e) => openPicker(e.currentTarget)}
                  sx={{ whiteSpace: 'nowrap' }}
                  aria-haspopup={detectedId == null ? 'menu' : undefined}
                >
                  Nächste freie
                </Button>
              </InputAdornment>
            ),
          },

          htmlInput: { inputMode: 'decimal', autoComplete: 'off', spellCheck: false },
        }}
      />
      <Typography
        variant="caption"
        component="div"
        sx={{ mt: 0.5, ml: 1.75, color: helperColor, minHeight: 18 }}
        role={helper.severity === 'warning' || helper.severity === 'error' ? 'alert' : undefined}
      >
        {helper.text}
      </Typography>
      <Menu open={menuAnchor != null} anchorEl={menuAnchor} onClose={() => setMenuAnchor(null)}>
        <MenuItem disabled dense>
          <ListItemText primary="Subnetz wählen" secondary="Die nächste freie Adresse wird eingetragen." />
        </MenuItem>
        {sortedSubnets.map((s) => (
          <MenuItem key={s.id} onClick={() => fetchNextFree(s.id)} dense>
            <ListItemText
              primary={`${s.name} (${s.cidr})`}
              secondary={s.freeCount != null ? `${s.freeCount} frei` : undefined}
            />
          </MenuItem>
        ))}
      </Menu>
    </Box>
  );
}
