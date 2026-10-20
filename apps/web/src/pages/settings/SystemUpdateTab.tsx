import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  LinearProgress,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import SystemUpdateAltIcon from '@mui/icons-material/SystemUpdateAlt';
import { api } from '../../api/client';
import { errorMessage, formatDateTime } from '../../lib/format';
import { systemUpdateQueryKey, isObsoleteFailure, useSystemUpdateStatus } from '../../lib/systemUpdate';
import { APP_VERSION } from '../../version';
import { UpdateSourceSettings } from '../../components/UpdateSourceSettings';

/** Tab „Updates" (Admin): Prüfung und Installation über den internen Dienst nv-updater. */
export default function SystemUpdateTab() {
  const qc = useQueryClient();
  const status = useSystemUpdateStatus(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();

  const check = useMutation({
    mutationFn: async () => (await api.post('/system/update/check', {})).data,
    onSuccess: (data) => {
      setError(undefined);
      qc.setQueryData(systemUpdateQueryKey, data);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const apply = useMutation({
    mutationFn: async () => {
      const version = status.data?.latest?.version;
      if (!version) throw new Error('Keine Zielversion vorhanden.');
      return (await api.post('/system/update/apply', { version, currentPassword: password })).data;
    },
    onSuccess: () => {
      setError(undefined);
      setPassword('');
      setConfirmOpen(false);
      qc.invalidateQueries({ queryKey: systemUpdateQueryKey });
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const data = status.data;
  const running = data?.job?.state === 'queued' || data?.job?.state === 'running';
  // Ein fehlgeschlagener Auftrag bleibt dauerhaft in der Statusdatei des
  // Updaters stehen; siehe isObsoleteFailure.
  const failed = data?.job?.state === 'failed' && !isObsoleteFailure(data.job, data.currentVersion);
  // Der Hinweis "bitte neu laden" gilt nur, solange dieser Browser noch die
  // alte Oberflaeche ausfuehrt. Nach dem Neuladen stimmt die eincompilierte
  // APP_VERSION mit der installierten ueberein - dann ist der Hinweis erledigt.
  // Ohne diese Bedingung bliebe er stehen, weil der Updater den letzten
  // Auftrag dauerhaft in seiner Statusdatei haelt (wie bei isObsoleteFailure).
  const success = data?.job?.state === 'success' && APP_VERSION !== data.currentVersion;
  const lastChecked = data?.lastCheckedAt ? formatDateTime(data.lastCheckedAt) : 'noch nicht geprüft';

  return (
    <Stack spacing={2} sx={{ maxWidth: 720 }}>
      <Card>
        <CardContent>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{
              justifyContent: 'space-between',
              alignItems: { xs: 'stretch', sm: 'flex-start' },
            }}
          >
            <Box>
              <Typography variant="h6">Anwendungsupdates</Typography>
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                Prüfung und Installation erfolgen über den getrennten, internen Dienst nv-updater.
              </Typography>
            </Box>
            <Button
              variant="outlined"
              startIcon={<SystemUpdateAltIcon />}
              disabled={!data?.configured || check.isPending || running}
              onClick={() => check.mutate()}
              sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}
            >
              Jetzt prüfen
            </Button>
          </Stack>

          {status.isLoading && <LinearProgress sx={{ mt: 2 }} />}
          {status.isError && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {errorMessage(status.error)}
            </Alert>
          )}
          {error && (
            <Alert severity="error" sx={{ mt: 2 }} role="alert">
              {error}
            </Alert>
          )}
          {data && !data.configured && (
            <Alert severity="info" sx={{ mt: 2 }}>
              {data.message ?? 'nv-updater ist noch nicht eingerichtet.'} Die Aktivierung erfolgt einmalig auf dem
              Docker-Host.
            </Alert>
          )}
          {data?.configured && (
            <Stack spacing={2} sx={{ mt: 2 }}>
              <Stack
                direction="row"
                spacing={1}
                useFlexGap
                sx={{
                  flexWrap: 'wrap',
                }}
              >
                <Chip label={`Installiert: ${data.currentVersion}`} />
                <Chip label={`Updater: ${data.updaterVersion ?? 'unbekannt'}`} variant="outlined" />
                {data.latest && (
                  <Chip
                    label={`Neuester Release: ${data.latest.version}`}
                    color={data.updateAvailable ? 'warning' : 'success'}
                  />
                )}
              </Stack>
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                }}
              >
                Letzte Prüfung: {lastChecked}
              </Typography>
              {data.updateAvailable && data.latest && !running && (
                <Alert
                  severity="warning"
                  action={
                    <Button
                      color="inherit"
                      onClick={() => {
                        apply.reset();
                        setError(undefined);
                        setConfirmOpen(true);
                      }}
                    >
                      Update installieren
                    </Button>
                  }
                >
                  Version {data.latest.version} ist verfügbar. Vor der Installation wird automatisch ein
                  Datenbank-Backup erstellt.
                </Alert>
              )}
              {!data.updateAvailable && data.latest && !running && (
                <Alert severity="success">Die Installation ist auf dem neuesten Stand.</Alert>
              )}
              {running && (
                <Box>
                  <Alert severity="info">{data.job?.message ?? 'Update wird ausgeführt …'}</Alert>
                  <LinearProgress sx={{ mt: 1 }} />
                  <Typography
                    variant="caption"
                    sx={{
                      color: 'text.secondary',
                    }}
                  >
                    Phase: {data.job?.stage ?? 'Vorbereitung'}
                  </Typography>
                </Box>
              )}
              {failed && <Alert severity="error">{data.job?.message ?? 'Das Update ist fehlgeschlagen.'}</Alert>}
              {success && (
                <Alert
                  severity="success"
                  action={
                    <Button color="inherit" onClick={() => window.location.reload()}>
                      Neu laden
                    </Button>
                  }
                >
                  {data.job?.message ?? 'Update erfolgreich.'}
                </Alert>
              )}
            </Stack>
          )}
        </CardContent>
      </Card>

      {data?.configured && <UpdateSourceSettings />}
      <Alert severity="warning">
        nv-updater besitzt bewusst weitreichende Docker-Rechte. Sein Netzwerkzugriff ist intern. Die konfigurierte
        Update-Quelle und die Image-Digests werden vor der Installation geprüft.
      </Alert>

      <Dialog
        open={confirmOpen}
        onClose={() => !apply.isPending && setConfirmOpen(false)}
        maxWidth="sm"
        fullWidth
        aria-labelledby="update-confirm-title"
      >
        <DialogTitle id="update-confirm-title">Update auf {data?.latest?.version} installieren?</DialogTitle>
        <DialogContent>
          <Alert severity="warning" sx={{ mb: 2 }}>
            Die Anwendung ist während des Updates kurzzeitig nicht erreichbar. Bei einem Fehler wird ein Rollback
            versucht.
          </Alert>
          {apply.isError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {errorMessage(apply.error)}
            </Alert>
          )}
          <TextField
            // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins erste Feld des gerade geöffneten Dialogs
            autoFocus
            fullWidth
            type="password"
            label="Aktuelles Passwort zur Bestätigung"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </DialogContent>
        <DialogActions>
          <Button disabled={apply.isPending} onClick={() => setConfirmOpen(false)}>
            Abbrechen
          </Button>
          <Button
            variant="contained"
            color="warning"
            disabled={!password || apply.isPending}
            onClick={() => apply.mutate()}
          >
            {apply.isPending ? 'Wird gestartet …' : 'Update starten'}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
