import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { api } from '../../api/client';
import { FormDialog } from '../FormDialog';
import { errorMessage } from '../../lib/format';
import { toast } from '../../lib/toast';
import type { SwitchModel } from '../../types';

import { configFormats } from './configFormats';
type Format = (typeof configFormats)[number][0];
export type SshCapture = { captureId: string; format: Format; expiresAt: string };
type Values = { description: string | null; mode: string; untagged: number | null; tagged: number[] };
type PortRow = {
  sourceName: string;
  line: number;
  portId: number | null;
  portName: string | null;
  skipped: boolean;
  changed: boolean;
  before?: Values;
  after?: Values;
};
type Preview = {
  previewToken: string;
  canApply: boolean;
  changes: number;
  ports: PortRow[];
  vlans: { vlanId: number; beforeName: string | null; afterName: string; action: string }[];
  errors: { line: number; message: string }[];
  warnings: { line: number; message: string }[];
};
const vlanText = (value: Values) =>
  `${value.mode} · ungetaggt: ${value.untagged ?? '–'} · getaggt: ${value.tagged.join(', ') || '–'}`;

export function ConfigImportDialog({ sw, onClose, capture }: { sw: SwitchModel; onClose: () => void; capture?: SshCapture }) {
  const qc = useQueryClient();
  const [format, setFormat] = useState<Format>(capture?.format ?? 'CISCO_IOS');
  const [configuration, setConfiguration] = useState(''),
    [filename, setFilename] = useState('');
  const [createMissingVlans, setCreate] = useState(true),
    [updateVlanNames, setRename] = useState(false);
  const [replaceTaggedVlans, setReplace] = useState(false),
    [includeVlans, setInclude] = useState(true);
  const [portMap, setPortMap] = useState<Record<string, number>>({});
  const [preview, setPreview] = useState<Preview>(),
    [mappingChanged, setMappingChanged] = useState(false);
  const [mappingRow, setMappingRow] = useState<PortRow>(),
    [mappingTarget, setMappingTarget] = useState('');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string>();
  const resetPreview = () => {
    setPreview(undefined);
    setMappingChanged(false);
    setError(undefined);
  };
  const sourceChanged = () => {
    resetPreview();
    setPortMap({});
  };
  const selectedId = (row: PortRow) => portMap[row.sourceName] ?? (row.skipped ? 0 : row.portId);
  const targetName = (row: PortRow) =>
    selectedId(row) === 0
      ? 'Nicht übernehmen'
      : (sw.ports?.find((port) => port.id === selectedId(row))?.name ?? 'Bitte zuordnen');
  const submit = async () => {
    if (busy) return;
    if (!capture && !configuration.trim()) {
      setError('Bitte eine Textkonfiguration einfügen oder eine Datei auswählen.');
      return;
    }
    const payload = {
      format,
      ...(capture ? { captureId: capture.captureId } : { configuration, format }),
      createMissingVlans,
      updateVlanNames,
      replaceTaggedVlans,
      includeVlans,
      portMap,
    };
    setBusy(true);
    setError(undefined);
    try {
      if (!preview || mappingChanged) {
        setPreview((await api.post<Preview>(`/import/switches/${sw.id}/${capture ? 'ssh' : 'configuration'}/preview`, capture ? { ...payload, format: undefined } : payload)).data);
        setMappingChanged(false);
      } else if (preview.canApply) {
        const result = (
          await api.post<{ appliedPorts: number; createdVlans: number; renamedVlans: number }>(
            `/import/switches/${sw.id}/${capture ? 'ssh' : 'configuration'}/apply`,
            { ...payload, ...(capture ? { format: undefined } : {}), previewToken: preview.previewToken },
          )
        ).data;
        await qc.invalidateQueries({
          predicate: (query) =>
            [
              'switches',
              'switch',
              'ports',
              'vlans',
              'vlan',
              'racks',
              'rack',
              'dashboard',
              'equipment',
              'audit',
              'history',
              'consistency',
              'devices',
              'device',
              'outlets',
              'outlet',
              'patchpanels',
              'patchpanel',
              'topology-links',
              'topology-drift',
              'search',
            ].includes(String(query.queryKey[0])),
        });
        toast.success(
          `${result.appliedPorts} Ports übernommen, ${result.createdVlans} VLANs angelegt, ${result.renamedVlans} VLANs umbenannt.`,
        );
        onClose();
      }
    } catch (err) {
      setError(errorMessage(err));
      setPreview(undefined);
      setMappingChanged(false);
    } finally {
      setBusy(false);
    }
  };
  const proposeNumbers = () => {
    if (!preview) return;
    const number = (name: string) => /\d+$/.exec(name)?.[0];
    const next = { ...portMap },
      rows = preview.ports;
    const occupied = new Set(rows.map(selectedId).filter((id) => id != null && id !== 0));
    for (const row of rows) {
      if (selectedId(row) != null) continue;
      const suffix = number(row.sourceName);
      if (!suffix || rows.filter((other) => number(other.sourceName) === suffix).length !== 1) continue;
      const candidates = (sw.ports ?? []).filter((port) => number(port.name) === suffix);
      if (candidates.length !== 1 || occupied.has(candidates[0].id)) continue;
      next[row.sourceName] = candidates[0].id;
      occupied.add(candidates[0].id);
    }
    setPortMap(next);
    setMappingChanged(true);
  };
  return (
    <>
      <FormDialog
        hosted={!!capture}
        open
        title="Konfiguration importieren"
        maxWidth="lg"
        onCancel={onClose}
        onSubmit={submit}
        loading={busy}
        error={error}
        dirty={!!capture || !!configuration.trim()}
        submitLabel={!preview || mappingChanged ? 'Vorschau erstellen' : 'Änderungen übernehmen'}
        submitDisabled={!!preview && !mappingChanged && !preview.canApply}
      >
        <Stack spacing={2} sx={{ mt: 1, minWidth: 0 }}>
          <Alert severity="info">
            Ziel: <strong>{sw.hostname}</strong>. Der Import ergänzt die Dokumentation. Verkabelungen und Portnamen
            bleiben erhalten. {capture ? 'Der SSH-Abruf liegt verschlüsselt für höchstens sieben Tage vor.' : 'Bei aktivierten Freigaben wird der Antrag mit seinen Eingaben höchstens sieben Tage verschlüsselt bereitgehalten. Ohne Freigabe wird die Originaldatei nicht archiviert.'} Es werden keine Änderungen an Geräte gesendet.
          </Alert>
          <TextField
            select
            label="Konfigurationsformat"
            value={format}
            disabled={busy || !!capture}
            onChange={(event) => {
              setFormat(event.target.value as Format);
              sourceChanged();
            }}
          >
            {configFormats.map(([key, label]) => (
              <MenuItem key={key} value={key}>
                {label}
              </MenuItem>
            ))}
          </TextField>
          {!capture && <><Button component="label" variant="outlined" disabled={busy} sx={{ alignSelf: 'flex-start' }}>
            Datei auswählen
            <input
              type="file"
              hidden
              accept=".txt,.cfg,.conf,.config,.xml,text/plain,text/xml,application/xml"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file) return;
                if (file.size > 1_000_000) {
                  setError('Die Datei darf höchstens 1 MB groß sein.');
                  return;
                }
                setBusy(true);
                try {
                  const text = await file.text();
                  setConfiguration(text);
                  setFilename(file.name);
                  sourceChanged();
                } catch {
                  setError('Datei konnte nicht gelesen werden.');
                } finally {
                  setBusy(false);
                }
              }}
            />
          </Button>
          {filename && (
            <Typography variant="caption" sx={{ overflowWrap: 'anywhere' }}>
              {filename}
            </Typography>
          )}
          <TextField
            multiline
            minRows={5}
            maxRows={12}
            label={format === 'SOPHOS_SFOS' ? 'Entities.xml' : 'Textkonfiguration'}
            value={configuration}
            disabled={busy}
            slotProps={{ htmlInput: { maxLength: 1_000_000, spellCheck: false } }}
            onChange={(event) => {
              setConfiguration(event.target.value);
              setFilename('');
              sourceChanged();
            }}
            helperText={
              format === 'SOPHOS_SFOS'
                ? 'Entities.xml aus dem Sophos-Export entpacken. Unterstützt werden VLANs und deren physische Eltern-Ports.'
                : 'Lesbarer CLI-/Running-Config-Export als UTF-8, maximal 1 MB. Verschlüsselte oder binäre Backups vorher als Text exportieren.'
            }
          /></>}
          <Stack>
            <FormControlLabel
              control={
                <Checkbox
                  checked={includeVlans}
                  disabled={busy}
                  onChange={(event) => {
                    setInclude(event.target.checked);
                    resetPreview();
                  }}
                />
              }
              label="VLANs und Portmodus übernehmen"
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={createMissingVlans}
                  disabled={busy || !includeVlans}
                  onChange={(event) => {
                    setCreate(event.target.checked);
                    resetPreview();
                  }}
                />
              }
              label="Fehlende VLANs anlegen"
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={updateVlanNames}
                  disabled={busy || !includeVlans}
                  onChange={(event) => {
                    setRename(event.target.checked);
                    resetPreview();
                  }}
                />
              }
              label="Bestehende VLAN-Namen aktualisieren (gilt im gesamten Mandanten)"
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={replaceTaggedVlans}
                  disabled={busy || !includeVlans}
                  onChange={(event) => {
                    setReplace(event.target.checked);
                    resetPreview();
                  }}
                />
              }
              label="Getaggte VLANs durch die erkannte Liste ersetzen (nur bei vollständigem Export)"
            />
          </Stack>
          <Typography variant="body2" color="text.secondary">
            Standardmäßig werden getaggte VLANs ergänzt. Fehlende Befehle löschen keine Angaben. Nicht abbildbare
            Einstellungen werden in der Vorschau genannt.
          </Typography>
          {preview && (
            <>
              <Typography variant="h6" component="h3">
                Vorschau: {preview.changes} Änderungen
              </Typography>
              {mappingChanged && (
                <Alert severity="warning">
                  Portzuordnungen geändert. Vor der Übernahme die Vorschau erneut erstellen.
                </Alert>
              )}
              {!!preview.errors.length && (
                <Alert severity="error">
                  <Box component="ul" sx={{ m: 0, pl: 2 }}>
                    {preview.errors.map((item, i) => (
                      <li key={i}>
                        {item.line ? `Zeile ${item.line}: ` : ''}
                        {item.message}
                      </li>
                    ))}
                  </Box>
                </Alert>
              )}
              {!!preview.warnings.length && (
                <Alert severity="warning">
                  <Box component="ul" sx={{ m: 0, pl: 2 }}>
                    {preview.warnings.map((item, i) => (
                      <li key={i}>
                        {item.line ? `Zeile ${item.line}: ` : ''}
                        {item.message}
                      </li>
                    ))}
                  </Box>
                </Alert>
              )}
              {!preview.changes && !preview.errors.length && (
                <Alert severity="info">Keine Änderungen an den vorhandenen Angaben erforderlich.</Alert>
              )}
              {!!preview.ports.length && (
                <>
                  <Button onClick={proposeNumbers} disabled={busy} sx={{ alignSelf: 'flex-start' }}>
                    Portnummern vorschlagen
                  </Button>
                  <Typography variant="caption">
                    Dieser Vorschlag verwendet die letzte Portnummer nur bei beidseitig eindeutigen Treffern.
                    Zuordnungen prüfen; weitere Ports einzeln zuordnen oder überspringen.
                  </Typography>
                  <Typography variant="caption" sx={{ display: { xs: 'block', sm: 'none' } }}>
                    Alle Vergleichswerte durch seitliches Verschieben der Tabelle anzeigen.
                  </Typography>
                  <TableContainer sx={{ maxHeight: 420 }}>
                    <Table
                      stickyHeader
                      size="small"
                      aria-label="Portänderungen aus Konfiguration"
                      sx={{
                        minWidth: 720,
                        '& td': { verticalAlign: 'top', overflowWrap: 'anywhere', minWidth: 140, maxWidth: 290 },
                        '& button': { whiteSpace: 'nowrap' },
                      }}
                    >
                      <TableHead>
                        <TableRow>
                          <TableCell>Konfigurationsport</TableCell>
                          <TableCell>Zielport</TableCell>
                          <TableCell>Vorher</TableCell>
                          <TableCell>Nachher</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {preview.ports.map((row) => (
                          <TableRow key={row.sourceName} sx={{ bgcolor: row.changed ? 'action.hover' : undefined }}>
                            <TableCell>{row.sourceName}</TableCell>
                            <TableCell>
                              {targetName(row)}
                              <br />
                              <Button
                                size="small"
                                disabled={busy}
                                aria-label={`Port ${row.sourceName} zuordnen`}
                                onClick={() => {
                                  setMappingRow(row);
                                  setMappingTarget(String(selectedId(row) ?? ''));
                                }}
                              >
                                Zuordnen
                              </Button>
                            </TableCell>
                            <TableCell>
                              {row.before ? (
                                <>
                                  {row.before.description || '–'}
                                  <br />
                                  {vlanText(row.before)}
                                </>
                              ) : (
                                '–'
                              )}
                            </TableCell>
                            <TableCell>
                              {mappingChanged ? (
                                'Vorschau erneut erstellen'
                              ) : row.skipped ? (
                                'Wird übersprungen'
                              ) : row.after ? (
                                <>
                                  {row.after.description || '–'}
                                  <br />
                                  {vlanText(row.after)}
                                </>
                              ) : (
                                'Zuordnung erforderlich'
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </>
              )}
              {!!preview.vlans.length && (
                <TableContainer sx={{ maxHeight: 280 }}>
                  <Table size="small" stickyHeader aria-label="VLAN-Änderungen aus Konfiguration">
                    <TableHead>
                      <TableRow>
                        <TableCell>VLAN-ID</TableCell>
                        <TableCell>Bisheriger Name</TableCell>
                        <TableCell>Name nach Übernahme</TableCell>
                        <TableCell>Aktion</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {preview.vlans.map((vlan) => (
                        <TableRow key={vlan.vlanId}>
                          <TableCell>{vlan.vlanId}</TableCell>
                          <TableCell>{vlan.beforeName ?? '–'}</TableCell>
                          <TableCell>{vlan.afterName}</TableCell>
                          <TableCell>
                            {vlan.action === 'CREATE'
                              ? 'Anlegen'
                              : vlan.action === 'RENAME'
                                ? 'Umbenennen'
                                : 'Beibehalten'}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </>
          )}
        </Stack>
      </FormDialog>
      <Dialog open={!!mappingRow} onClose={() => setMappingRow(undefined)} maxWidth="sm" fullWidth>
        <DialogTitle>Port zuordnen: {mappingRow?.sourceName}</DialogTitle>
        <DialogContent>
          <TextField
            select
            fullWidth
            label="Zielport für Import"
            sx={{ mt: 1 }}
            value={mappingTarget}
            onChange={(event) => setMappingTarget(event.target.value)}
          >
            <MenuItem value="" disabled>
              Bitte auswählen
            </MenuItem>
            <MenuItem value="0">Nicht übernehmen</MenuItem>
            {(sw.ports ?? []).map((port) => (
              <MenuItem key={port.id} value={String(port.id)}>
                {port.name}
              </MenuItem>
            ))}
          </TextField>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setMappingRow(undefined)}>Abbrechen</Button>
          <Button
            disabled={!mappingTarget}
            onClick={() => {
              if (mappingRow) setPortMap((current) => ({ ...current, [mappingRow.sourceName]: Number(mappingTarget) }));
              setMappingChanged(true);
              setMappingRow(undefined);
            }}
          >
            Zuordnung verwenden
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
