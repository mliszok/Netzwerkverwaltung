import { useEffect, useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link as RouterLink } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Card,
  CardContent,
  Chip,
  Collapse,
  FormControlLabel,
  Link,
  Skeleton,
  Stack,
  Switch,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import NetworkCheckIcon from '@mui/icons-material/NetworkCheck';
import SyncIcon from '@mui/icons-material/Sync';
import EditIcon from '@mui/icons-material/Edit';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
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
 *
 * Die Karte ist einklappbar: Der Kopf zeigt den Status-Chip immer; Hinweis,
 * Aktionen und Formular stehen im aufgeklappten Teil. Sie startet aufgeklappt,
 * wenn SNMP konfiguriert ist, sonst eingeklappt – und auf schmalen Bildschirmen
 * immer eingeklappt, damit die Ports nicht hinter der SNMP-Konfiguration liegen.
 */
export function SnmpConfigCard({ switchId, canEdit }: Props) {
  const qc = useQueryClient();
  const theme = useTheme();
  const narrow = useMediaQuery(theme.breakpoints.down('md'));
  const bodyId = useId();
  const [editing, setEditing] = useState(false);
  const [inherit, setInherit] = useState(true);
  const [form, setForm] = useState<SnmpCredForm>(EMPTY_CRED);
  const [error, setError] = useState<string>();
  const [testResult, setTestResult] = useState<SnmpTestResult | null>(null);
  // Klappzustand: `null` = noch nicht von Hand geändert, dann gilt der Standard
  // aus Konfiguration und Bildschirmbreite (abgeleitet, kein Effekt nötig).
  const [openOverride, setOpenOverride] = useState<boolean | null>(null);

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
  const sourceChip = !cfg ? (
    cfgQ.isLoading ? (
      <Skeleton variant="rounded" width={120} height={24} />
    ) : null
  ) : cfg.effectiveSource === 'tenant' ? (
    <Chip size="small" color="info" label="Mandanten-Standard" />
  ) : cfg.effectiveSource === 'switch' ? (
    <Chip size="small" color="success" label="eigene Zugangsdaten" />
  ) : (
    <Chip size="small" variant="outlined" label="nicht konfiguriert" />
  );

  // Standard: schmal immer zu; breit offen, sobald SNMP konfiguriert ist.
  // Während des Ladens gilt „nicht konfiguriert" (zu) – die Karte klappt dann
  // ggf. auf, statt erst offen zu sein und zuzufallen. „Bearbeiten" liegt im
  // aufgeklappten Teil, das Formular kann also nur bei offener Karte starten.
  const open = openOverride ?? (!narrow && configured);

  return (
    <Card sx={{ mb: 2 }} component="section" aria-labelledby="snmp-card-title">
      <CardContent>
        <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center' }}>
          {/* Kopf als Schaltfläche: Titel, Status-Chip und Pfeil klappen den Rest auf/zu. */}
          <ButtonBase
            onClick={() => setOpenOverride(!open)}
            aria-expanded={open}
            aria-controls={bodyId}
            sx={{
              flex: 1,
              minWidth: 0,
              justifyContent: 'flex-start',
              gap: 1,
              flexWrap: 'wrap',
              textAlign: 'left',
              borderRadius: 1,
              // Fläche etwas über den Text hinaus – leichter zu treffen, Fokusring sichtbar.
              mx: -1,
              px: 1,
              py: 0.5,
              '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
            }}
          >
            <ExpandMoreIcon
              fontSize="small"
              sx={{
                color: 'text.secondary',
                transform: open ? 'rotate(0deg)' : 'rotate(-90deg)',
                transition: 'transform .2s',
                '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
              }}
            />
            <Typography variant="h6" component="h2" id="snmp-card-title">
              SNMP / Topologie
            </Typography>
            {sourceChip}
          </ButtonBase>
        </Stack>

        {/* Ladefehler immer sichtbar – sonst bleibt eine leere, zugeklappte Karte. */}
        {cfgQ.isError && (
          <Alert
            severity="error"
            sx={{ mt: 1 }}
            action={
              <Button color="inherit" size="small" onClick={() => cfgQ.refetch()}>
                Erneut versuchen
              </Button>
            }
          >
            SNMP-Einstellungen konnten nicht geladen werden: {errorMessage(cfgQ.error)}
          </Alert>
        )}

        <Collapse in={open} id={bodyId}>
          <Box sx={{ pt: 1.5 }}>
            {canEdit && !editing && (
              <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', mb: 1 }}>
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
              </Stack>
            )}

            {cfgQ.isLoading && <Skeleton variant="text" width="60%" />}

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
                    Ohne SNMP-Zugangsdaten sind Topologie-Scan (LLDP/CDP) und Link-Status nicht möglich. {SNMP_V2C_HINT}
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
          </Box>
        </Collapse>
      </CardContent>
    </Card>
  );
}
