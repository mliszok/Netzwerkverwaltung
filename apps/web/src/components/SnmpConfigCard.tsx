import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, Card, CardContent, Chip, FormControlLabel, Stack, Switch, Typography,
} from '@mui/material';
import { api } from '../api/client';
import { errorMessage } from '../lib/format';
import { SnmpCredentialFields, EMPTY_CRED, credFromStatus, snmpBody, type SnmpCredForm } from './SnmpCredentialFields';
import type { SnmpStatus, SwitchSnmpConfig } from '../types';

interface Props {
  switchId: number;
  canEdit: boolean;
}

function statusLine(s: SnmpStatus): string {
  if (!s.version) return 'nicht hinterlegt';
  return s.version === 'v3'
    ? `SNMPv3 · ${s.securityName ?? '–'} · Auth ${s.authProto ?? '–'} · Priv ${s.privProto ?? '–'} · Port ${s.port}`
    : `SNMPv2c · Community hinterlegt · Port ${s.port}`;
}

// SNMP-Zugangsdaten eines Switches: standardmäßig wird der Mandanten-Standard
// geerbt; optional eigene Zugangsdaten pro Gerät. Secrets serverseitig verschlüsselt.
export function SnmpConfigCard({ switchId, canEdit }: Props) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [inherit, setInherit] = useState(true);
  const [form, setForm] = useState<SnmpCredForm>(EMPTY_CRED);
  const [error, setError] = useState<string>();

  const { data: cfg } = useQuery({
    queryKey: ['switch-snmp', switchId],
    queryFn: async () => (await api.get<SwitchSnmpConfig>(`/switches/${switchId}/snmp`)).data,
  });

  useEffect(() => {
    if (cfg && editing) {
      setInherit(cfg.inherit);
      setForm(credFromStatus(cfg.own.version ? cfg.own : cfg.tenantDefault));
    }
  }, [editing, cfg]);

  const save = useMutation({
    mutationFn: async () => {
      const body = inherit ? { inherit: true } : { inherit: false, ...snmpBody(form) };
      await api.patch(`/switches/${switchId}/snmp`, body);
    },
    onSuccess: async () => { setEditing(false); setError(undefined); await qc.invalidateQueries({ queryKey: ['switch-snmp', switchId] }); },
    onError: (e) => setError(errorMessage(e)),
  });

  if (!cfg) return null;
  const sourceChip = cfg.effectiveSource === 'tenant'
    ? <Chip size="small" color="info" label="Mandanten-Standard" />
    : cfg.effectiveSource === 'switch'
      ? <Chip size="small" color="success" label="eigene Zugangsdaten" />
      : <Chip size="small" variant="outlined" label="nicht konfiguriert" />;

  return (
    <Card sx={{ mb: 2 }}>
      <CardContent>
        <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
          <Typography variant="h6">SNMP / Topologie</Typography>
          {sourceChip}
          <Box sx={{ flex: 1 }} />
          {canEdit && !editing && (
            <Button size="small" variant="outlined" onClick={() => setEditing(true)}>Bearbeiten</Button>
          )}
        </Stack>

        {!editing && (
          <Typography variant="body2" color="text.secondary">
            {cfg.inherit
              ? `Erbt den Mandanten-Standard: ${statusLine(cfg.tenantDefault)}`
              : `Eigene Zugangsdaten: ${statusLine(cfg.own)}`}
          </Typography>
        )}

        {editing && (
          <Stack spacing={2} sx={{ mt: 1 }}>
            {error && <Alert severity="error" onClose={() => setError(undefined)}>{error}</Alert>}
            <FormControlLabel
              control={<Switch checked={inherit} onChange={(e) => setInherit(e.target.checked)} />}
              label="Mandanten-Standard verwenden"
            />
            {inherit ? (
              <Alert severity="info">
                Dieser Switch nutzt die Mandanten-Zugangsdaten: {statusLine(cfg.tenantDefault)}.
                {cfg.tenantDefault.version ? '' : ' Es ist noch kein Mandanten-Standard hinterlegt (in den Einstellungen).'}
              </Alert>
            ) : (
              <SnmpCredentialFields form={form} setForm={setForm} status={cfg.own} />
            )}
            <Stack direction="row" spacing={1}>
              <Button variant="contained" disabled={save.isPending} onClick={() => save.mutate()}>Speichern</Button>
              <Button onClick={() => { setEditing(false); setError(undefined); }}>Abbrechen</Button>
            </Stack>
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}
