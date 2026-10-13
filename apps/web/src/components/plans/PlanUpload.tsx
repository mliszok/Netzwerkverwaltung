import { useEffect, useState } from 'react';
import { Alert, Box, Button, CircularProgress, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useMutation } from '@tanstack/react-query';
import { api } from '../../api/client';
import { errorMessage } from '../../lib/format';
import { FormDialog } from '../FormDialog';
import type { Floor } from '../../types';
import type { FloorPlan } from './types';

export function PlanUpload({
  floors,
  initialFloorId,
  onClose,
  onSaved,
}: {
  floors: Floor[];
  initialFloorId: number;
  onClose: () => void;
  onSaved: (plan: FloorPlan) => void;
}) {
  const [file, setFile] = useState<File>();
  const [floorId, setFloorId] = useState(initialFloorId || floors[0]?.id || 0);
  const [name, setName] = useState('');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ file: File; page: number; blob: Blob; url: string }>();
  // Each render owns its PDF task and object URL; stale page/file work cannot
  // replace a newer selection. Original files never leave the authenticated API.
  useEffect(() => {
    if (!file) return;
    let live = true,
      url: string | undefined,
      destroy: (() => void) | undefined;
    const run = async () => {
      setBusy(true);
      setError('');
      setPreview(undefined);
      try {
        if (!file.size || file.size > 20 * 1024 * 1024) throw new Error('Bitte eine Datei bis 20 MB auswählen.');
        const canvas = document.createElement('canvas');
        if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
          const pdfjs = await import('pdfjs-dist');
          if (!live) return;
          pdfjs.GlobalWorkerOptions.workerSrc = `${import.meta.env.BASE_URL}pdfjs-assets/pdf.worker.min.js`;
          const task = pdfjs.getDocument({
            data: new Uint8Array(await file.arrayBuffer()),
            useWasm: false,
            useSystemFonts: true,
            cMapUrl: `${import.meta.env.BASE_URL}pdfjs-assets/cmaps/`,
            cMapPacked: true,
            standardFontDataUrl: `${import.meta.env.BASE_URL}pdfjs-assets/standard_fonts/`,
          });
          destroy = () => {
            void task.destroy();
          };
          if (!live) {
            destroy();
            return;
          }
          const pdf = await task.promise;
          if (!live) return;
          setPages(pdf.numPages);
          const p = await pdf.getPage(page),
            size = p.getViewport({ scale: 1 });
          const viewport = p.getViewport({ scale: Math.min(2, 3000 / Math.max(size.width, size.height)) });
          canvas.width = Math.max(1, Math.floor(viewport.width));
          canvas.height = Math.max(1, Math.floor(viewport.height));
          await p.render({ canvas, viewport }).promise;
        } else {
          if (!['image/png', 'image/jpeg'].includes(file.type)) throw new Error('Erlaubt sind PDF, PNG und JPG.');
          const bitmap = await createImageBitmap(file);
          try {
            const scale = Math.min(1, 3000 / Math.max(bitmap.width, bitmap.height));
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            const context = canvas.getContext('2d');
            if (!context) throw new Error('Bildvorschau konnte nicht erstellt werden.');
            context.fillStyle = '#fff';
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          } finally {
            bitmap.close();
          }
          if (live) setPages(1);
        }
        const blob = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Vorschau konnte nicht erstellt werden.'))),
            'image/png',
          ),
        );
        if (blob.size > 8 * 1024 * 1024)
          throw new Error('Die Vorschau ist größer als 8 MB. Bitte den Plan mit geringerer Auflösung auswählen.');
        if (live) {
          url = URL.createObjectURL(blob);
          setPreview({ file, page, blob, url });
        }
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : 'Der Plan konnte nicht gelesen werden.');
      } finally {
        destroy?.();
        if (live) setBusy(false);
      }
    };
    void run();
    return () => {
      live = false;
      destroy?.();
      if (url) URL.revokeObjectURL(url);
    };
  }, [file, page]);
  const upload = useMutation({
    mutationFn: async () => {
      if (!file || !preview || preview.file !== file || preview.page !== page || busy || !name.trim() || !floorId)
        throw new Error('Datei, fertig geladene Vorschau, Planbezeichnung und Etage auswählen.');
      const body = new FormData();
      body.append('file', file);
      body.append('preview', preview.blob, 'preview.png');
      body.append('floorId', String(floorId));
      body.append('name', name.trim());
      body.append('page', String(page));
      return (await api.post<FloorPlan>('/floor-plans', body)).data;
    },
    onSuccess: onSaved,
  });
  return (
    <FormDialog
      open
      title="Gebäudeplan hochladen"
      maxWidth="md"
      onCancel={onClose}
      onSubmit={() => upload.mutateAsync().then(() => undefined)}
      loading={upload.isPending}
      dirty={!!file || !!name}
      error={error || (upload.isError ? errorMessage(upload.error) : undefined)}
      submitLabel="Plan speichern & Räume zuordnen"
    >
      <Stack spacing={2}>
        <Alert severity="info">
          Jeder Upload legt einen neuen Planstand an. Bestehende Pläne bleiben erhalten. Raumflächen werden auf dem
          neuen Plan neu zugeordnet.
        </Alert>
        <Button component="label" variant="outlined" disabled={upload.isPending}>
          PDF, PNG oder JPG auswählen (max. 20 MB)
          <input
            hidden
            type="file"
            accept="application/pdf,image/png,image/jpeg"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                setFile(f);
                setPage(1);
                setPages(1);
                setName(f.name.replace(/\.[^.]+$/, '').slice(0, 255));
                upload.reset();
              }
              e.target.value = '';
            }}
          />
        </Button>
        {file && <Typography sx={{ overflowWrap: 'anywhere' }}>{file.name}</Typography>}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            label="Etage"
            select
            fullWidth
            value={floorId || ''}
            disabled={upload.isPending}
            onChange={(e) => setFloorId(Number(e.target.value))}
          >
            {floors.map((f) => (
              <MenuItem key={f.id} value={f.id}>
                {f.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="PDF-Seite"
            type="number"
            fullWidth
            value={page}
            disabled={pages <= 1 || upload.isPending}
            helperText={`${pages} Seite(n)`}
            slotProps={{ htmlInput: { min: 1, max: pages } }}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isInteger(n) && n >= 1 && n <= pages) setPage(n);
            }}
          />
        </Stack>
        <TextField
          label="Planbezeichnung"
          value={name}
          required
          disabled={upload.isPending}
          onChange={(e) => setName(e.target.value)}
          slotProps={{ htmlInput: { maxLength: 255 } }}
        />
        {busy && (
          <Box role="status">
            <CircularProgress size={20} /> Vorschau wird erstellt …
          </Box>
        )}
        {preview && !busy && (
          <Box
            component="img"
            src={preview.url}
            alt={`Vorschau, Seite ${page}`}
            sx={{
              maxWidth: '100%',
              maxHeight: 460,
              objectFit: 'contain',
              bgcolor: '#fff',
              border: 1,
              borderColor: 'divider',
            }}
          />
        )}
      </Stack>
    </FormDialog>
  );
}
