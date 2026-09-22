import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link as RouterLink } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  FormControlLabel,
  Link,
  Skeleton,
  Stack,
  Switch,
  Typography,
} from '@mui/material';
import NetworkCheckIcon from '@mui/icons-material/NetworkCheck';
import SyncIcon from '@mui/icons-material/Sync';
import EditIcon from '@mui/icons-material/Edit';
import { api } from '../api/client';
import { queryKeys } from '../api/queries';
import { errorMessage } from '../lib/format';
import { toast } from '../lib/toast';
import { SnmpCredentialFields, EMPTY_CRED, credFromStatus, snmpBody, type SnmpCredForm } from './SnmpCredentialFields';
import type { SnmpStatus, SwitchSnmpConfig } from '../types';

interface Props {
  switchId: number;
  canEdit: boolean;
}

/** Antwort von POST /switches/:id/snmp-test. */
interface SnmpTestResult {
  ok: boolean;
  message: string;
}
/** Antwort von POST /switches/:id/poll-status. */
interface PollStatusResult {
  polled: number;
  matched: number;
  total: number;
}

/** Hinweis: SNMPv2c ohne hinterlegte Community zählt als nicht konfiguriert. */
export const SNMP_V2C_HINT = 'SNMPv2c ohne hinterlegte Community gilt als nicht konfiguriert.';

function statusLine(s: SnmpStatus): string {
  if (!s.version) return 'nicht hinterlegt';
  if (s.version === 'v3') {
    return `SNMPv3 · ${s.securityName || '–'} · Auth ${s.authProto ?? '–'} · Priv ${s.privProto ?? '–'} · Port ${s.port}`;
  }
  return s.hasCommunity
    ? `SNMPv2c · Community hinterlegt · Port ${s.port}`
    : `SNMPv2c · ohne Community (gilt als nicht konfiguriert) · Port ${s.port}`;
}

/**
 * SNMP an einem Ort: Zugangsdaten des Switches (geerbt vom Mandanten-Standard
 * oder eigene), „SNMP testen" und „Link-Status abrufen". Secrets werden
 * serverseitig verschlüsselt und nie zurückgegeben.
 */
export function SnmpConfigCard({ switchId, canEdit }: Props) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [inherit, setInherit] = useState(true);
  const [form, setForm] = useState<SnmpCredForm>(EMPTY_CRED);
  const [error, setError] = useState<string>();
  const [testResult, setTestResult] = useState<SnmpTestResult | null>(null);

  const cfgQ = useQuery({
    queryKey: queryKeys.switches.snmp(switchId),
    queryFn: async () => (await api.get<SwitchSnmpConfig>(`/switches/${switchId}/snmp`)).data,
  });
  const cfg = cfgQ.data;

  useEffect(() => {
    if (cfg && editing) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Formular aus dem geladenen SNMP-Status vorbelegen, sobald der Bearbeitungsmodus startet
      setInherit(cfg.inherit);
      setForm(credFromStatus(cfg.own.version ? cfg.own : cfg.tenantDefault));
    }
  }, [editing, cfg]);

  const save = useMutation({
    mutationFn: async () => {
      const body = inherit ? { inherit: true } : { inherit: false, ...snmpBody(form) };
      await api.patch(`/switches/${switchId}/snmp`, body);
    },
    onSuccess: async () => {
      setEditing(false);
      setError(undefined);
      setTestResult(null);
      await qc.invalidateQueries({ queryKey: queryKeys.switches.snmp(switchId) });
      toast.success('SNMP-Einstellungen gespeichert.');
    },
    onError: (e) => setError(errorMessage(e)),
  });

  // SNMP-Erreichbarkeit testen (vor Scan/Speichern) – ohne Schreibvorgang.
  const testSnmp = useMutation({
    mutationFn: async () => (await api.post<SnmpTestResult>(`/switches/${switchId}/snmp-test`)).data,
    onSuccess: (r) => setTestResult(r),
    onError: (e) => setTestResult({ ok: false, message: errorMessage(e) }),
  });

  // SNMP-Abruf des Link-Status (ifOperStatus) aller Ports – manuell ausgelöst.
  const pollStatus = useMutation({
    mutationFn: async () => (await api.post<PollStatusResult>(`/switches/${switchId}/poll-status`)).data,
    onSuccess: async (r) => {
      toast.success(`Link-Status abgerufen: ${r.matched} von ${r.total} Ports aktualisiert.`);
      await qc.invalidateQueries({ queryKey: queryKeys.switches.detail(switchId) });
      await qc.invalidateQueries({ queryKey: queryKeys.dashboard.stats });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const configured = !!cfg && cfg.effectiveSource !== 'none';
  const sourceChip = !cfg ? null : cfg.effectiveSource === 'tenant' ? (
    <Chip size="small" color="info" label="Mandanten-Standard" />
  ) : cfg.effectiveSource === 'switch' ? (
    <Chip size="small" color="success" label="eigene Zugangsdaten" />
  ) : (
    <Chip size="small" variant="outlined" label="nicht konfiguriert" />
  );

  return (
    <Card sx={{ mb: 2 }} component="section" aria-labelledby="snmp-card-title">
      <CardContent>
        <Stack
          direction="row"
          spacing={1}
          useFlexGap
          sx={{
            alignItems: 'center',
            mb: 1,
            flexWrap: 'wrap',
            rowGap: 1,
          }}
        >
          <Typography variant="h6" component="h2" id="snmp-card-title">
            SNMP / Topologie
          </Typography>
          {sourceChip}
          <Box sx={{ flex: 1 }} />
          {canEdit && !editing && (
            <>
              <Button
                size="small"
                startIcon={<NetworkCheckIcon />}
                disabled={testSnmp.isPending || !cfg}
                onClick={() => testSnmp.mutate()}
              >
                {testSnmp.isPending ? 'Teste …' : 'SNMP testen'}
              </Button>
              <Button
                size="small"
                startIcon={<SyncIcon />}
                disabled={pollStatus.isPending || !cfg}
                onClick={() => pollStatus.mutate()}
              >
                {pollStatus.isPending ? 'Frage ab …' : 'Link-Status abrufen'}
              </Button>
              <Button
                size="small"
                variant="outlined"
                startIcon={<EditIcon />}
                onClick={() => setEditing(true)}
                disabled={!cfg}
              >
                Bearbeiten
              </Button>
            </>
          )}
        </Stack>

        {cfgQ.isLoading && <Skeleton variant="text" width="60%" />}
        {cfgQ.isError && (
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={() => cfgQ.refetch()}>
                Erneut versuchen
              </Button>
            }
          >
            SNMP-Einstellungen konnten nicht geladen werden: {errorMessage(cfgQ.error)}
          </Alert>
        )}

        {cfg && !editing && (
          <Stack spacing={1}>
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              {cfg.inherit
                ? `Erbt den Mandanten-Standard: ${statusLine(cfg.tenantDefault)}`
                : `Eigene Zugangsdaten: ${statusLine(cfg.own)}`}
            </Typography>
            {!configured && (
              <Alert severity="info" sx={{ py: 0 }}>
                Ohne SNMP-Zugangsdaten sind Topologie-Scan (LLDP) und Link-Status nicht möglich. {SNMP_V2C_HINT}
                {cfg.inherit && !cfg.tenantDefault.version && (
                  <>
                    {' '}
                    Der Mandanten-Standard wird in den{' '}
                    <Link component={RouterLink} to="/settings">
                      Einstellungen
                    </Link>{' '}
                    gepflegt.
                  </>
                )}
              </Alert>
            )}
            {testResult && (
              <Alert severity={testResult.ok ? 'success' : 'error'} onClose={() => setTestResult(null)}>
                {testResult.message}
              </Alert>
            )}
          </Stack>
        )}

        {cfg && editing && (
          <Stack spacing={2} sx={{ mt: 1 }}>
            {error && (
              <Alert severity="error" onClose={() => setError(undefined)}>
                {error}
              </Alert>
            )}
            <FormControlLabel
              control={<Switch checked={inherit} onChange={(e) => setInherit(e.target.checked)} />}
              label="Mandanten-Standard verwenden"
            />
            {inherit ? (
              <Alert severity="info">
                Dieser Switch nutzt die Mandanten-Zugangsdaten: {statusLine(cfg.tenantDefault)}.
                {cfg.tenantDefault.version
                  ? ''
                  : ' Es ist noch kein Mandanten-Standard hinterlegt (in den Einstellungen).'}
              </Alert>
            ) : (
              <SnmpCredentialFields form={form} setForm={setForm} status={cfg.own} />
            )}
            <Stack direction="row" spacing={1}>
              <Button variant="contained" disabled={save.isPending} onClick={() => save.mutate()}>
                Speichern
              </Button>
              <Button
                onClick={() => {
                  setEditing(false);
                  setError(undefined);
                }}
              >
                Abbrechen
              </Button>
            </Stack>
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}
