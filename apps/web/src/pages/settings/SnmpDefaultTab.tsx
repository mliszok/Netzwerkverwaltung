import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import { api } from '../../api/client';
import { queryKeys } from '../../api/queries';
import { errorMessage } from '../../lib/format';
import {
  SnmpCredentialFields,
  EMPTY_CRED,
  credFromStatus,
  snmpBody,
  type SnmpCredForm,
} from '../../components/SnmpCredentialFields';
import { QueryState } from '../../components/QueryState';
import type { SnmpStatus } from '../../types';

/** Tab „SNMP" (Admin): mandantenweiter SNMP-Standard für die Topologieerkennung. */
export default function SnmpDefaultTab() {
  const qc = useQueryClient();
  const [form, setForm] = useState<SnmpCredForm>(EMPTY_CRED);
  const [error, setError] = useState<string>();
  const [info, setInfo] = useState<string>();

  const q = useQuery({
    queryKey: queryKeys.snmpDefault,
    queryFn: async () => (await api.get<SnmpStatus>('/topology/snmp-default')).data,
  });
  const cfg = q.data;
  // Formular aus dem geladenen Status vorbelegen – als Effekt, nicht während des Renderns.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Formular aus dem geladenen Mandanten-Standard vorbelegen
    if (cfg) setForm(credFromStatus(cfg));
  }, [cfg]);

  const save = useMutation({
    mutationFn: async () => {
      await api.put('/topology/snmp-default', snmpBody(form));
    },
    onSuccess: async () => {
      setError(undefined);
      setInfo('Mandanten-Standard gespeichert.');
      await qc.invalidateQueries({ queryKey: queryKeys.snmpDefault });
    },
    onError: (e) => {
      setInfo(undefined);
      setError(errorMessage(e));
    },
  });
  const clear = useMutation({
    mutationFn: async () => {
      await api.delete('/topology/snmp-default');
    },
    onSuccess: async () => {
      setError(undefined);
      setInfo('Mandanten-Standard entfernt.');
      setForm(EMPTY_CRED);
      await qc.invalidateQueries({ queryKey: queryKeys.snmpDefault });
    },
    onError: (e) => {
      setInfo(undefined);
      setError(errorMessage(e));
    },
  });

  return (
    <Card sx={{ maxWidth: 640 }}>
      <CardContent>
        <Typography variant="h6" gutterBottom>
          SNMP-Standard (Topologie)
        </Typography>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
            mb: 2,
          }}
        >
          Zugangsdaten, die alle Netzwerkknoten dieses Mandanten standardmäßig für die Topologieerkennung (LLDP via
          SNMP) verwenden. Einzelne Netzwerkknoten können auf ihrer Detailseite eigene Daten hinterlegen. Die
          Management-IP wird je Netzwerkknoten gepflegt. Read-only; Secrets werden verschlüsselt gespeichert.
        </Typography>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(undefined)} role="alert">
            {error}
          </Alert>
        )}
        {info && (
          <Alert severity="success" sx={{ mb: 2 }} onClose={() => setInfo(undefined)}>
            {info}
          </Alert>
        )}
        <QueryState query={q} inline>
          {(status) => (
            <>
              {status.version && (
                <Chip
                  size="small"
                  color="success"
                  sx={{ mb: 2 }}
                  label={`hinterlegt: ${status.version === 'v3' ? `SNMPv3 · ${status.securityName ?? '–'}` : 'SNMPv2c'}`}
                />
              )}
              <SnmpCredentialFields form={form} setForm={setForm} status={status} />
              <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
                <Button variant="contained" disabled={save.isPending} onClick={() => save.mutate()}>
                  Speichern
                </Button>
                {status.version && (
                  <Button color="error" disabled={clear.isPending} onClick={() => clear.mutate()}>
                    Entfernen
                  </Button>
                )}
              </Stack>
            </>
          )}
        </QueryState>
      </CardContent>
    </Card>
  );
}
