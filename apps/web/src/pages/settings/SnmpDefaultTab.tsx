import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Card,
  CardContent,
  Chip,
  FormControlLabel,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { api } from '../../api/client';
import { queryKeys, useTenants } from '../../api/queries';
import { useTenant } from '../../store/tenant';
import { useRole } from '../../lib/useRole';
import { errorMessage, formatDateTime } from '../../lib/format';
import { toast } from '../../lib/toast';
import { useUnsavedChanges } from '../../lib/unsavedChanges';
import {
  SnmpCredentialFields,
  EMPTY_CRED,
  credFromStatus,
  snmpBody,
  type SnmpCredForm,
} from '../../components/SnmpCredentialFields';
import { QueryState } from '../../components/QueryState';
import type { SnmpStatus, Tenant } from '../../types';

/** Erlaubter Abstand zweier automatischer Läufe in Stunden (wie im Backend-DTO). */
const INTERVAL_MIN = 1;
const INTERVAL_MAX = 168;

/**
 * Zeitgesteuerter Topologie-Scan für den aktuell gewählten Mandanten (nur
 * Administratoren). Die Einstellungen hängen am Mandanten und werden über
 * PATCH /tenants/:id gespeichert; den Zeitpunkt des letzten Laufs schreibt
 * ausschließlich der Planer im Backend.
 */
function ScheduledScanCard() {
  const qc = useQueryClient();
  const currentId = useTenant((s) => s.currentId);
  const reloadStore = useTenant((s) => s.load);
  const q = useTenants();

  const [enabled, setEnabled] = useState(false);
  const [interval, setIntervalHours] = useState('24');
  const [error, setError] = useState<string>();

  const [baseline, setBaseline] = useState<{ enabled: boolean; interval: string } | null>(null);
  const tenant: Tenant | undefined = q.data?.find((t) => t.id === currentId);
  // Formular aus dem geladenen Mandanten vorbelegen – als Effekt, nicht während des Renderns.
  useEffect(() => {
    if (!tenant || baseline) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Einmalige Vorbelegung des unveränderten Formulars.
    setBaseline({ enabled: !!tenant.topologyScanEnabled, interval: String(tenant.topologyScanInterval ?? 24) });
    setEnabled(tenant.topologyScanEnabled ?? false);
    setIntervalHours(String(tenant.topologyScanInterval ?? 24));
  }, [tenant, baseline]);

  const save = useMutation({
    mutationFn: async () => {
      const hours = Number(interval);
      if (!Number.isInteger(hours) || hours < INTERVAL_MIN || hours > INTERVAL_MAX) {
        throw new Error(
          `Das Intervall muss eine ganze Zahl zwischen ${INTERVAL_MIN} und ${INTERVAL_MAX} Stunden sein.`,
        );
      }
      await api.patch(`/tenants/${currentId}`, { topologyScanEnabled: enabled, topologyScanInterval: hours });
      setBaseline({ enabled, interval });
    },
    onSuccess: async () => {
      setError(undefined);
      toast.success('Einstellungen für den zeitgesteuerten Scan gespeichert.');
      await qc.invalidateQueries({ queryKey: queryKeys.tenants.all });
      await reloadStore();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  useUnsavedChanges(!!baseline && (enabled !== baseline.enabled || interval !== baseline.interval), 'Scanzeitplan', () => save.mutateAsync());
  return (
    <Card sx={{ maxWidth: 640, mt: 3 }}>
      <CardContent>
        <Typography variant="h6" component="h2" gutterBottom>
          Zeitgesteuerter Scan
        </Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>
          Der Server wiederholt die Topologieerkennung dieses Mandanten in festem Abstand. Abweichungen zwischen
          dokumentierten und tatsächlich erkannten Uplinks erscheinen anschließend in der Konsistenzprüfung und im
          Auditlog. Voraussetzung sind nutzbare SNMP-Zugangsdaten.
        </Typography>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(undefined)} role="alert">
            {error}
          </Alert>
        )}
        <QueryState query={q} inline>
          {() =>
            !tenant ? (
              <Alert severity="info">Kein Mandant ausgewählt.</Alert>
            ) : (
              <>
                <FormControlLabel
                  control={
                    <Switch
                      checked={enabled}
                      onChange={(e) => setEnabled(e.target.checked)}
                      slotProps={{ input: { 'aria-label': 'Zeitgesteuerten Scan aktivieren' } }}
                    />
                  }
                  label="Zeitgesteuerten Scan aktivieren"
                />
                <TextField
                  label="Intervall (Stunden)"
                  type="number"
                  value={interval}
                  disabled={!enabled}
                  fullWidth
                  sx={{ mt: 2 }}
                  helperText={`${INTERVAL_MIN} bis ${INTERVAL_MAX} Stunden (168 = eine Woche).`}
                  slotProps={{ htmlInput: { min: INTERVAL_MIN, max: INTERVAL_MAX, step: 1 } }}
                  onChange={(e) => setIntervalHours(e.target.value)}
                />
                <Typography variant="body2" sx={{ color: 'text.secondary', mt: 2 }}>
                  Letzter automatischer Lauf: {formatDateTime(tenant.topologyScanLastRun, 'noch keiner')}
                </Typography>
                {tenant.topologyScanEnabled && <Typography variant="body2" sx={{ mt: 1 }}>
                  Nächster Lauf: {tenant.topologyScanLastRun ? formatDateTime(new Date(new Date(tenant.topologyScanLastRun).getTime() + (tenant.topologyScanInterval ?? 24) * 3600000).toISOString()) : 'beim nächsten Planerzyklus'}
                </Typography>}
                <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
                  <Button variant="contained" disabled={save.isPending} onClick={() => save.mutate()}>
                    Speichern
                  </Button>
                </Stack>
              </>
            )
          }
        </QueryState>
      </CardContent>
    </Card>
  );
}

/** Tab „SNMP" (Admin): mandantenweiter SNMP-Standard für die Topologieerkennung. */
export default function SnmpDefaultTab() {
  const { isAdmin } = useRole();
  const qc = useQueryClient();
  const [form, setForm] = useState<SnmpCredForm>(EMPTY_CRED);
  const [error, setError] = useState<string>();
  const [info, setInfo] = useState<string>();

  const q = useQuery({
    queryKey: queryKeys.snmpDefault,
    queryFn: async () => (await api.get<SnmpStatus>('/topology/snmp-default')).data,
  });
  const cfg = q.data;
  const [baseline, setBaseline] = useState<SnmpCredForm | null>(null);
  // Formular aus dem geladenen Status vorbelegen – als Effekt, nicht während des Renderns.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Formular aus dem geladenen Mandanten-Standard vorbelegen
    if (cfg && !baseline) { const next = credFromStatus(cfg); setBaseline(next); setForm(next); }
  }, [cfg, baseline]);

  const save = useMutation({
    mutationFn: async () => {
      await api.put('/topology/snmp-default', snmpBody(form));
      const status = (await api.get<SnmpStatus>('/topology/snmp-default')).data;
      const next = credFromStatus(status);
      setBaseline(next);
      setForm(next);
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
      setBaseline(EMPTY_CRED);
      setForm(EMPTY_CRED);
      await qc.invalidateQueries({ queryKey: queryKeys.snmpDefault });
    },
    onError: (e) => {
      setInfo(undefined);
      setError(errorMessage(e));
    },
  });
  useUnsavedChanges(!!baseline && JSON.stringify(form) !== JSON.stringify(baseline), 'SNMP-Standard', () => save.mutateAsync());

  return (
    <>
      <Card sx={{ maxWidth: 640 }}>
        <CardContent>
          <Typography variant="h6" component="h2" gutterBottom>
            SNMP-Standard (Topologie)
          </Typography>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              mb: 2,
            }}
          >
            Zugangsdaten, die alle Netzwerkgeräte dieses Mandanten standardmäßig für die Topologieerkennung (LLDP/CDP via
            SNMP) verwenden. Einzelne Netzwerkgeräte können auf ihrer Detailseite eigene Daten hinterlegen. Die
            Management-IP wird je Netzwerkgeräte gepflegt. Read-only; Secrets werden verschlüsselt gespeichert.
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
      {/* Der Tab ist bereits Admin-only; die Rollenprüfung hält den Zugriff ausdrücklich fest. */}
      {isAdmin && <ScheduledScanCard />}
    </>
  );
}
