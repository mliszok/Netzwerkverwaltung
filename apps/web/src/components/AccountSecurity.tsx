import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, Chip, CircularProgress, Divider, Stack, TextField, Typography } from '@mui/material';
import { isAxiosError } from 'axios';
import { api, notifySessionChange } from '../api/client';
import { useAuth } from '../store/auth';
import { errorMessage } from '../lib/format';
import { FormDialog } from './FormDialog';

type Session = {
  id: string;
  current: boolean;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastSeenAt: string;
  absoluteExpiresAt: string;
  loginMethod: string;
};
type SecurityOverview = {
  user: { id: number; name: string };
  sessions: Session[];
  blockedUntil: string | null;
  failedCount: number;
  events: { id: number; kind: string; createdAt: string; ipAddress: string | null }[];
  reauthentication: { method: string; required: boolean; ssoAvailable: boolean };
  policy: { absoluteDays: number; retentionDays: number };
};
type Action =
  { scope: 'one' | 'others' | 'all'; sessionId?: string; label: string } | { scope: 'unlock'; label: string };
const date = (value: string) => new Date(value).toLocaleString();
const methods: Record<string, string> = { password: 'Passwort', password_mfa: 'Passwort + MFA', sso: 'SSO' };
const events: Record<string, string> = {
  login_success: 'Erfolgreiche Anmeldung',
  login_failure: 'Fehlgeschlagene Anmeldung',
  login_paused: 'Anmeldepause aktiviert',
  login_unlocked: 'Anmeldepause zurückgesetzt',
  logout: 'Abgemeldet',
  identity_confirmed: 'Identität erneut bestätigt',
  session_revoked: 'Sitzung beendet',
  sessions_revoked_all: 'Alle Sitzungen beendet',
  sessions_revoked_others: 'Andere Sitzungen beendet',
  mfa_enabled: 'MFA aktiviert',
  mfa_disabled: 'MFA deaktiviert',
  recovery_unlock: 'Anmeldepause über die Administrationskonsole zurückgesetzt',
};

function browserLabel(agent: string | null) {
  if (!agent) return 'Unbekannter Browser';
  const browser = /Edg\//.test(agent)
    ? 'Edge'
    : /Firefox\//.test(agent)
      ? 'Firefox'
      : /Chrome\//.test(agent)
        ? 'Chrome'
        : /Safari\//.test(agent)
          ? 'Safari'
          : 'Browser';
  const os =
    /iPad/.test(agent) || (/Macintosh/.test(agent) && /Mobile/.test(agent))
      ? 'iPadOS'
      : /iPhone/.test(agent)
        ? 'iOS'
        : /Android/.test(agent)
          ? 'Android'
          : /Windows/.test(agent)
            ? 'Windows'
            : /Mac/.test(agent)
              ? 'macOS'
              : /Linux/.test(agent)
                ? 'Linux'
                : '';
  return [browser, os].filter(Boolean).join(' · ');
}

export function AccountSecurity({ userId }: { userId?: number }) {
  const qc = useQueryClient(),
    endSession = useAuth((s) => s.endSession);
  const endpoint = userId ? `/auth/security/users/${userId}` : '/auth/security';
  const query = useQuery({
    queryKey: ['account-security', userId ?? 'me'],
    queryFn: async () => (await api.get<SecurityOverview>(endpoint)).data,
    refetchInterval: 30_000,
  });
  const [action, setAction] = useState<Action>();
  const [password, setPassword] = useState(''),
    [otpCode, setCode] = useState(''),
    [needsConfirmation, setNeedsConfirmation] = useState(false);
  const [error, setError] = useState<string>();
  const openAction = (next: Action) => {
    setError(undefined);
    setPassword('');
    setCode('');
    setNeedsConfirmation(!!query.data?.reauthentication.required && (next.scope !== 'one' || !!userId));
    setAction(next);
  };
  const submit = useMutation({
    mutationFn: async () => {
      if (!action) return;
      if (needsConfirmation) await api.post('/auth/security/reauth', { password, otpCode: otpCode || undefined });
      const result = await api.post<{ currentRevoked?: boolean }>(
        `${endpoint}/${action.scope === 'unlock' ? 'unlock' : 'revoke'}`,
        action.scope === 'unlock' ? {} : { scope: action.scope, sessionId: action.sessionId },
      );
      notifySessionChange();
      if (result.data.currentRevoked) {
        endSession();
        return;
      }
      setAction(undefined);
      setPassword('');
      setCode('');
      await qc.invalidateQueries({ queryKey: ['account-security'] });
    },
    onError: (e) => {
      if (isAxiosError(e) && e.response?.data?.code === 'REAUTH_REQUIRED') setNeedsConfirmation(true);
      setError(errorMessage(e));
    },
  });
  const sso = useMutation({
    mutationFn: async () => {
      const result = await api.post<{ url: string }>('/auth/sso/reauth', {
        returnTo: userId ? '/settings?tab=users' : '/settings?tab=account',
      });
      window.location.assign(result.data.url);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <Stack component="section" aria-label="Sitzungsverwaltung" spacing={2} sx={{ minWidth: 0, mt: userId ? 0 : 3 }}>
      {!userId && <Divider />}
      <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <Typography variant="h6">Angemeldete Sitzungen</Typography>
        <Button size="small" onClick={() => void query.refetch()}>
          Aktualisieren
        </Button>
      </Stack>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        Gilt für dieses Benutzerkonto in allen Mandanten. Mehrere Tabs einer Anmeldung gehören zu einer Sitzung.
      </Typography>
      {query.isPending && <CircularProgress size={24} aria-label="Sitzungen werden geladen" />}
      {query.isError && <Alert severity="error">{errorMessage(query.error)}</Alert>}
      {query.data && (
        <>
          <Typography variant="body2">
            Sitzungen enden spätestens nach {query.data.policy.absoluteDays} Tagen. Es gibt keinen zusätzlichen kurzen
            Inaktivitäts-Timeout.
          </Typography>
          {query.data.blockedUntil && (
            <Alert severity="warning">
              Anmeldung vorübergehend eingeschränkt bis {date(query.data.blockedUntil)}. Bestehende Sitzungen bleiben
              erhalten.
            </Alert>
          )}
          {userId && (
            <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
              <Typography variant="body2">
                {query.data.failedCount} Fehlversuche im aktuellen Beobachtungsfenster
              </Typography>
              <Button
                size="small"
                disabled={!query.data.failedCount && !query.data.blockedUntil}
                onClick={() => openAction({ scope: 'unlock', label: 'Anmeldepause zurücksetzen' })}
              >
                Anmeldepause zurücksetzen
              </Button>
            </Stack>
          )}
          {query.data.sessions.map((session) => (
            <Box key={session.id} sx={{ p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1 }}>
              <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ justifyContent: 'space-between', gap: 1 }}>
                <Box sx={{ minWidth: 0 }}>
                  <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                    <Typography sx={{ fontWeight: 600 }}>{browserLabel(session.userAgent)}</Typography>
                    {session.current && <Chip size="small" color="primary" label="Diese Sitzung" />}
                  </Stack>
                  <Typography variant="body2">
                    Angemeldet seit {date(session.createdAt)} · {methods[session.loginMethod] ?? 'Unbekannt'}
                  </Typography>
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    Zuletzt verwendet: etwa {date(session.lastSeenAt)}
                  </Typography>
                  <Box component="details" sx={{ mt: 1, overflowWrap: 'anywhere' }}>
                    <Box component="summary" sx={{ cursor: 'pointer' }}>
                      Details
                    </Box>
                    <Typography variant="body2">IP bei Anmeldung: {session.ipAddress ?? 'Nicht erfasst'}</Typography>
                    <Typography variant="body2">Spätestens neu anmelden: {date(session.absoluteExpiresAt)}</Typography>
                    <Typography variant="caption">
                      Browserangaben sind Hinweise, keine sichere Geräteidentifikation.
                    </Typography>
                  </Box>
                </Box>
                <Button
                  sx={{ alignSelf: 'start', flexShrink: 0 }}
                  onClick={() =>
                    openAction({
                      scope: 'one',
                      sessionId: session.id,
                      label: session.current ? 'Diese Sitzung abmelden' : 'Sitzung abmelden',
                    })
                  }
                >
                  Abmelden
                </Button>
              </Stack>
            </Box>
          ))}
          {!query.data.sessions.length && <Typography>Keine gültigen Sitzungen vorhanden.</Typography>}
          <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 1, flexWrap: 'wrap' }}>
            {!userId && (
              <Button
                variant="outlined"
                disabled={!query.data.sessions.some((s) => !s.current)}
                onClick={() => openAction({ scope: 'others', label: 'Alle anderen Sitzungen abmelden' })}
              >
                Alle anderen Sitzungen abmelden
              </Button>
            )}
            <Button
              variant="outlined"
              color="warning"
              disabled={!query.data.sessions.length}
              onClick={() =>
                openAction({ scope: 'all', label: userId ? 'Alle Sitzungen abmelden' : 'Überall abmelden' })
              }
            >
              {userId ? 'Alle Sitzungen abmelden' : 'Überall abmelden'}
            </Button>
          </Stack>
          <Box component="details">
            <Box component="summary" sx={{ cursor: 'pointer' }}>
              Sicherheitsereignisse
            </Box>
            <Typography variant="caption">
              Die letzten 30 Ereignisse · Aufbewahrung {query.data.policy.retentionDays} Tage
            </Typography>
            <Stack component="ul" spacing={1} sx={{ pl: 2, overflowWrap: 'anywhere' }}>
              {query.data.events.map((event) => (
                <Box component="li" key={event.id}>
                  <Typography variant="body2">
                    {date(event.createdAt)} · {events[event.kind] ?? 'Sicherheitsereignis'}
                  </Typography>
                  {event.ipAddress && (
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                      IP: {event.ipAddress}
                    </Typography>
                  )}
                </Box>
              ))}
            </Stack>
          </Box>
        </>
      )}
      {action && (
        <FormDialog
          open
          dirty={false}
          title={action.label}
          onCancel={() => {
            setAction(undefined);
            setPassword('');
            setCode('');
          }}
          onSubmit={() => submit.mutateAsync()}
          loading={submit.isPending || sso.isPending}
          error={error}
          submitLabel={action.scope === 'unlock' ? 'Zurücksetzen' : 'Abmelden'}
          hideSubmit={needsConfirmation && query.data?.reauthentication.method === 'sso'}
        >
          <Stack spacing={2} sx={{ mt: 1 }}>
            <Typography>
              {action.scope === 'unlock'
                ? 'Fehlversuche und Anmeldepause werden zurückgesetzt.'
                : action.scope === 'all'
                  ? 'Alle Anmeldesitzungen dieses Kontos werden beendet. Das gilt für alle Mandanten.'
                  : action.scope === 'others'
                    ? 'Die aktuelle Sitzung bleibt angemeldet. Alle anderen Anmeldesitzungen dieses Kontos werden beendet.'
                    : 'Die ausgewählte Sitzung wird beendet.'}
            </Typography>
            {needsConfirmation &&
              (query.data?.reauthentication.method === 'sso' ? (
                <>
                  <Alert severity="info">
                    Bestätigen Sie Ihre Identität beim SSO-Anbieter. Wählen Sie die gewünschte Aktion nach der Rückkehr
                    erneut aus.
                  </Alert>
                  <Button onClick={() => sso.mutate()} disabled={sso.isPending}>
                    Identität über SSO bestätigen
                  </Button>
                </>
              ) : (
                <>
                  <Alert severity="info">Bitte bestätigen Sie Ihre Identität für diese Aktion erneut.</Alert>
                  <TextField
                    label="Aktuelles Passwort"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <TextField
                    label="Authenticator- / Wiederherstellungscode"
                    autoComplete="one-time-code"
                    helperText="Nur erforderlich, wenn MFA aktiviert ist."
                    value={otpCode}
                    onChange={(e) => setCode(e.target.value)}
                  />
                  {query.data?.reauthentication.ssoAvailable && <Button onClick={() => sso.mutate()} disabled={sso.isPending}>Alternativ Identität über SSO bestätigen</Button>}
                </>
              ))}
          </Stack>
        </FormDialog>
      )}
    </Stack>
  );
}
