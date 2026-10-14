import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, Card, CardContent, Checkbox, Chip, CircularProgress, FormControlLabel, Stack, TextField, Typography } from '@mui/material';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import { api } from '../api/client';
import { queryKeys } from '../api/queries';
import { errorMessage, formatDateTime } from '../lib/format';
import { rackPhotoChangedFields, rackPhotoChangeText, rackPhotoStatus } from '../lib/rackPhoto';
import { toast } from '../lib/toast';
import { FormDialog } from './FormDialog';
import { ConfirmDialog } from './ConfirmDialog';
import type { Rack, RackPhoto, RackPhotoChange } from '../types';

function PhotoImage({ rackId, photo, onOpen }: { rackId: number; photo: RackPhoto; onOpen?: () => void }) {
  const [result, setResult] = useState<{ key: string; url?: string; error?: string } | null>(null);
  const key = `${photo.id}:${photo.updatedAt}`;
  useEffect(() => {
    let active = true, url: string | undefined;
    api.get(`/racks/${rackId}/photos/${photo.id}`, { responseType: 'blob' }).then(res => {
      if (!active) return;
      url = URL.createObjectURL(res.data);
      setResult({ key, url });
    }).catch(e => { if (active) setResult({ key, error: errorMessage(e) }); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [rackId, photo.id, key]);
  if (result?.key !== key) return <CircularProgress size={24} aria-label="Foto wird geladen" />;
  if (result.error) return <Alert severity="error">{result.error}</Alert>;
  const image = <Box component="img" src={result.url} alt={`Rack-Foto vom ${formatDateTime(photo.capturedAt ?? photo.uploadedAt)}`} sx={{ maxWidth: '100%', maxHeight: onOpen ? 440 : '75vh', display: 'block', mx: 'auto', objectFit: 'contain' }} />;
  return onOpen ? <Box component="button" type="button" aria-label="Rack-Foto vergrößern" onClick={onOpen} sx={{ p: 0, border: 0, width: '100%', bgcolor: 'transparent', cursor: 'zoom-in' }}>{image}</Box> : image;
}

export function RackPhotoCard({ rack, canEdit }: { rack: Rack; canEdit: boolean }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [captured, setCaptured] = useState(''), [comment, setComment] = useState(''), [current, setCurrent] = useState(false);
  const [uploadRevision, setUploadRevision] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false), [changesOpen, setChangesOpen] = useState(false);
  const [allChanges, setAllChanges] = useState(false);
  const [preview, setPreview] = useState<RackPhoto | null>(null);
  const [check, setCheck] = useState<{ photoId: number; expectedRevision: number } | null>(null);
  const [note, setNote] = useState(''), [removeOpen, setRemoveOpen] = useState(false);
  const status = rackPhotoStatus(rack), revision = rack.photoRevision ?? 0;
  const since = rack.photo?.checkedRevision ?? rack.photo?.baselineRevision ?? 0;
  const changeSince = allChanges ? 0 : since;
  const history = useInfiniteQuery({
    queryKey: ['rack-photo-history', rack.id], enabled: historyOpen, initialPageParam: undefined as number | undefined,
    queryFn: async ({ pageParam }) => (await api.get<RackPhoto[]>(`/racks/${rack.id}/photos`, { params: { beforeId: pageParam } })).data,
    getNextPageParam: page => page.length === 25 ? page[page.length - 1]?.id : undefined,
  });
  const changes = useInfiniteQuery({
    queryKey: ['rack-photo-changes', rack.id, changeSince], enabled: changesOpen, initialPageParam: undefined as number | undefined,
    queryFn: async ({ pageParam }) => (await api.get<RackPhotoChange[]>(`/racks/${rack.id}/photo-changes`, { params: { afterRevision: changeSince, beforeRevision: pageParam } })).data,
    getNextPageParam: page => page.length === 50 ? page[page.length - 1]?.revision : undefined,
  });
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: queryKeys.racks.all }),
      qc.invalidateQueries({ queryKey: queryKeys.racks.detail(rack.id) }),
      qc.invalidateQueries({ queryKey: ['rack-photo-history', rack.id] }),
      qc.invalidateQueries({ queryKey: ['rack-photo-changes', rack.id] }),
      qc.invalidateQueries({ queryKey: ['audit'] }),
    ]);
  };
  const upload = useMutation({
    mutationFn: async () => {
      if (!file) return;
      const data = new FormData(); data.append('file', file);
      if (captured) data.append('capturedAt', new Date(captured).toISOString());
      data.append('comment', comment); data.append('current', String(current)); data.append('expectedRevision', String(uploadRevision));
      await api.post(`/racks/${rack.id}/photo`, data);
    },
    onSuccess: async () => { setFile(null); await refresh(); toast.success('Foto gespeichert. Vorherige Fotos bleiben in der Fotohistorie erhalten.'); },
    onError: () => { void refresh(); },
  });
  const verify = useMutation({
    mutationFn: () => api.post(`/racks/${rack.id}/photo-check`, { ...check, note }),
    onSuccess: async () => { setCheck(null); await refresh(); toast.success('Foto als aktueller Rack-Aufbau bestätigt.'); },
    onError: () => { void refresh(); },
  });
  const remove = useMutation({
    mutationFn: () => api.delete(`/racks/${rack.id}/photo`),
    onSuccess: async () => { setRemoveOpen(false); await refresh(); toast.success('Aktuelles Foto entfernt. Die Fotohistorie bleibt erhalten.'); },
  });
  return <Card><CardContent><Stack spacing={1.5}>
    <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
      <Typography variant="subtitle2" component="h2" sx={{ flex: 1 }}>Rack-Foto</Typography>
      {canEdit && <Button size="small" startIcon={<PhotoCameraIcon />} onClick={() => input.current?.click()}>{rack.photo ? 'Neues Foto' : 'Foto hochladen'}</Button>}
    </Stack>
    <input ref={input} type="file" accept="image/*" hidden aria-label="Rack-Foto auswählen" onChange={e => {
      const selected = e.target.files?.[0]; e.target.value = '';
      if (!selected) return;
      if (selected.size > 5 * 1024 * 1024) { toast.error('Das Foto darf maximal 5 MB groß sein.'); return; }
      upload.reset(); setFile(selected); setCaptured(''); setComment(''); setCurrent(false); setUploadRevision(revision);
    }} />
    {status === 'stale' && <Alert severity="warning"><Typography sx={{ fontWeight: 600 }}>Foto aktualisieren</Typography>
      {rack.photo?.checkedRevision != null ? 'Seit der letzten Fotoprüfung' : rack.photo?.capturedAt ? 'Seit dem angegebenen Aufnahmedatum' : 'Seit dem Foto-Upload'} {revision - since === 1 ? 'wurde eine fotorelevante Änderung' : `wurden ${revision - since} fotorelevante Änderungen`} dokumentiert.
      {rack.photoChanges?.[0] && <Typography variant="caption" component="div">Letzte Änderung: {formatDateTime(rack.photoChanges[0].createdAt)}</Typography>}
      <Box><Button size="small" onClick={() => setChangesOpen(true)}>Änderungen ansehen</Button></Box>
    </Alert>}
    {status === 'unverified' && <Alert severity="info">Aktualität ungeprüft. Ein Upload allein bestätigt den aktuellen Rack-Aufbau nicht.</Alert>}
    {status === 'current' && <Chip size="small" color="success" label="Foto geprüft – aktueller Rack-Aufbau" sx={{ alignSelf: 'flex-start', maxWidth: '100%' }} />}
    {rack.photo ? <>
      <PhotoImage rackId={rack.id} photo={rack.photo} onOpen={() => setPreview(rack.photo!)} />
      <Typography variant="caption">Aufgenommen: {formatDateTime(rack.photo.capturedAt, 'unbekannt')}<br />Hochgeladen: {formatDateTime(rack.photo.uploadedAt)} · {rack.photo.uploadedByName ?? 'Benutzer unbekannt'}
        {rack.photo.checkedAt && <><br />Geprüft: {formatDateTime(rack.photo.checkedAt)} · {rack.photo.checkedByName ?? 'Benutzer unbekannt'}</>}
      </Typography>
      {rack.photo.comment && <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{rack.photo.comment}</Typography>}
      {canEdit && <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <Button size="small" onClick={() => { verify.reset(); setNote(''); setCheck({ photoId: rack.photo!.id, expectedRevision: revision }); }}>Foto geprüft</Button>
        <Button size="small" color="error" onClick={() => { remove.reset(); setRemoveOpen(true); }}>Aktuelles Foto entfernen</Button>
      </Stack>}
    </> : <Typography variant="body2" color="text.secondary">Kein aktuelles Foto hinterlegt.</Typography>}
    <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
      <Button size="small" onClick={() => setHistoryOpen(true)}>Fotohistorie</Button>
      {revision > 0 && status !== 'stale' && <Button size="small" onClick={() => setChangesOpen(true)}>Rack-Änderungen ansehen</Button>}
    </Stack>
    <FormDialog open={file != null} title="Rack-Foto hochladen" submitLabel="Foto speichern" onCancel={() => setFile(null)} onSubmit={() => upload.mutateAsync()} loading={upload.isPending} error={upload.isError ? errorMessage(upload.error) : undefined}>
      <Stack spacing={2} sx={{ mt: 1 }}>
        <Typography sx={{ overflowWrap: 'anywhere' }}>{file?.name}</Typography>
        <TextField type="datetime-local" label="Aufgenommen am (optional)" value={captured} onChange={e => setCaptured(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} helperText="Leer lassen, wenn der tatsächliche Aufnahmezeitpunkt unbekannt ist." />
        <TextField label="Kommentar (optional)" value={comment} onChange={e => setComment(e.target.value)} multiline minRows={2} slotProps={{ htmlInput: { maxLength: 1000 } }} />
        <FormControlLabel control={<Checkbox checked={current} onChange={e => setCurrent(e.target.checked)} />} label="Foto zeigt den aktuellen Rack-Aufbau" />
        <Alert severity="info">Nur bestätigen, wenn das Foto dem jetzigen Aufbau und der Verkabelung entspricht. Vorherige Fotos werden archiviert.</Alert>
        {uploadRevision !== revision && <Alert severity="warning">Der Rack-Aufbau hat sich geändert. Bitte den Upload abbrechen, neu öffnen und den aktuellen Stand prüfen.</Alert>}
      </Stack>
    </FormDialog>
    <FormDialog open={check != null} title="Foto prüfen" submitLabel="Als aktuell bestätigen" onCancel={() => setCheck(null)} onSubmit={() => verify.mutateAsync().then(() => undefined)} loading={verify.isPending} error={verify.isError ? errorMessage(verify.error) : undefined}>
      <Stack spacing={2} sx={{ mt: 1 }}><Alert severity="info">Ich habe das Foto mit dem tatsächlichen Aufbau und der Verkabelung verglichen. Es entspricht dem aktuellen Rack-Zustand.</Alert>
        <TextField label="Prüfnotiz (optional)" value={note} onChange={e => setNote(e.target.value)} multiline slotProps={{ htmlInput: { maxLength: 1000 } }} />
        <Typography variant="body2">Die Prüfung wird mit Benutzer und Zeitpunkt gespeichert. Das Aufnahmedatum bleibt unverändert.</Typography>
      </Stack>
    </FormDialog>
    <ConfirmDialog open={removeOpen} title="Aktuelles Foto entfernen" confirmLabel="Entfernen" message="Das Foto wird aus der Rack-Ansicht entfernt. Es bleibt mit seinen Prüfnachweisen in der Fotohistorie erhalten." onCancel={() => setRemoveOpen(false)} onConfirm={() => remove.mutateAsync().then(() => undefined)} loading={remove.isPending} error={remove.isError ? errorMessage(remove.error) : undefined} />
    <FormDialog open={historyOpen} title="Fotohistorie" hideSubmit cancelLabel="Schließen" onCancel={() => setHistoryOpen(false)} onSubmit={() => undefined} maxWidth="md">
      <Stack spacing={2} sx={{ mt: 1 }}>
        {history.isPending && <CircularProgress size={24} />}
        {history.isError && <Alert severity="error">{errorMessage(history.error)}</Alert>}
        {history.data?.pages.flat().length === 0 && <Typography>Keine Fotos hinterlegt.</Typography>}
        {history.data?.pages.flat().map(photo => <Card key={photo.id} variant="outlined"><CardContent><Stack spacing={1}>
          <Typography sx={{ fontWeight: 600 }}>{photo.id === rack.photo?.id ? 'Aktuelles Foto' : 'Archiviertes Foto'} · Hochgeladen {formatDateTime(photo.uploadedAt)}</Typography>
          <Typography variant="body2">Aufgenommen: {formatDateTime(photo.capturedAt, 'unbekannt')} · Hochgeladen von {photo.uploadedByName ?? 'Benutzer unbekannt'}</Typography>
          {photo.comment && <Typography sx={{ overflowWrap: 'anywhere' }}>{photo.comment}</Typography>}
          <Button sx={{ alignSelf: 'flex-start' }} onClick={() => setPreview(photo)}>Foto ansehen</Button>
          {photo.checks?.map(item => <Typography key={item.id} variant="body2" sx={{ overflowWrap: 'anywhere' }}>Geprüft {formatDateTime(item.checkedAt)} · {item.checkedByName ?? 'Benutzer unbekannt'} · Rack-Stand {item.revision}{item.note ? ` · ${item.note}` : ''}</Typography>)}
          {!photo.checks?.length && <Typography variant="caption">Kein Prüfnachweis vorhanden.</Typography>}
        </Stack></CardContent></Card>)}
        {history.hasNextPage && <Button disabled={history.isFetchingNextPage} onClick={() => { void history.fetchNextPage(); }}>Weitere Fotos laden</Button>}
      </Stack>
    </FormDialog>
    <FormDialog open={changesOpen} title="Fotorelevante Rack-Änderungen" hideSubmit cancelLabel="Schließen" onCancel={() => setChangesOpen(false)} onSubmit={() => undefined} maxWidth="md">
      <Stack spacing={2} sx={{ mt: 1 }}>
        <FormControlLabel control={<Checkbox checked={allChanges} onChange={e => setAllChanges(e.target.checked)} />} label="Gesamte Rack-Änderungshistorie anzeigen" />
        {allChanges ? <Typography variant="body2">Alle fotorelevanten Änderungen seit Einführung der Fotohistorie, auch vor früheren Prüfungen.</Typography> :
        <Typography variant="body2">{rack.photo?.checkedRevision != null ? 'Änderungen seit der letzten Bestätigung des aktuellen Fotos.' : rack.photo?.baselineRevision != null ? rack.photo.capturedAt ? 'Dokumentierte Änderungen nach dem angegebenen Aufnahmedatum. Das Foto wurde noch nicht geprüft.' : 'Dokumentierte Änderungen nach dem Upload. Das Aufnahmedatum ist unbekannt und das Foto wurde noch nicht geprüft.' : 'Dokumentierte Änderungen seit Einführung der Fotohistorie. Der ursprüngliche Fotostand ist nicht bekannt.'}</Typography>
        }
        {changes.isPending && <CircularProgress size={24} />}
        {changes.isError && <Alert severity="error">{errorMessage(changes.error)}</Alert>}
        {changes.data?.pages.flat().length === 0 && <Typography>Keine Änderungen seit diesem Fotostand.</Typography>}
        {changes.data?.pages.flat().map(change => <Box key={change.id} sx={{ borderBottom: 1, borderColor: 'divider', pb: 1 }}>
          <Typography sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{rackPhotoChangeText(change)}</Typography>
          <Typography variant="caption">{formatDateTime(change.createdAt)} · Rack-Stand {change.revision}</Typography>
          {rackPhotoChangedFields(change).map((line, index) => <Typography key={index} variant="body2" sx={{ overflowWrap: 'anywhere' }}>{line}</Typography>)}
        </Box>)}
        {changes.hasNextPage && <Button disabled={changes.isFetchingNextPage} onClick={() => { void changes.fetchNextPage(); }}>Weitere Änderungen laden</Button>}
      </Stack>
    </FormDialog>
    <FormDialog open={preview != null} title="Rack-Foto" hideSubmit cancelLabel="Schließen" onCancel={() => setPreview(null)} onSubmit={() => undefined} maxWidth="lg">
      {preview && <PhotoImage rackId={rack.id} photo={preview} />}
    </FormDialog>
  </Stack></CardContent></Card>;
}
