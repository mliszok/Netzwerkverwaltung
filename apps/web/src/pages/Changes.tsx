import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Box, Card, CardContent, Chip, Collapse, IconButton, LinearProgress, MenuItem, Stack, Table,
  TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { ScrollTable } from '../components/ScrollTable';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import { api } from '../api/client';
import type { AuditEntry } from '../types';

const actionColor: Record<string, 'success' | 'info' | 'error' | 'default'> = {
  CREATE: 'success',
  UPDATE: 'info',
  DELETE: 'error',
};

const actionLabel: Record<string, string> = {
  CREATE: 'Angelegt',
  UPDATE: 'Geändert',
  DELETE: 'Gelöscht',
};

function ValueBlock({ title, value }: { title: string; value: unknown }) {
  if (value == null) return null;
  return (
    <Box sx={{ minWidth: 220 }}>
      <Typography variant="caption" color="text.secondary">{title}</Typography>
      <Box component="pre" sx={{
        m: 0, mt: 0.5, p: 1, borderRadius: 1, bgcolor: 'action.hover', fontSize: 12,
        fontFamily: 'monospace', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
      }}>
        {JSON.stringify(value, null, 2)}
      </Box>
    </Box>
  );
}

function ChangeRow({ c }: { c: AuditEntry }) {
  const [open, setOpen] = useState(false);
  const hasDetails = c.oldValue != null || c.newValue != null;
  return (
    <>
      <TableRow hover sx={{ '& > *': { borderBottom: hasDetails && open ? 'unset' : undefined } }}>
        <TableCell padding="checkbox">
          {hasDetails && (
            <IconButton size="small" onClick={() => setOpen((v) => !v)}>
              {open ? <KeyboardArrowUpIcon fontSize="small" /> : <KeyboardArrowDownIcon fontSize="small" />}
            </IconButton>
          )}
        </TableCell>
        <TableCell>{new Date(c.createdAt).toLocaleString('de-DE')}</TableCell>
        <TableCell>{c.objectType} #{c.objectId}</TableCell>
        <TableCell>
          <Chip size="small" color={actionColor[c.action] ?? 'default'} label={actionLabel[c.action] ?? c.action} />
        </TableCell>
        <TableCell>{c.user?.name ?? 'System'}</TableCell>
      </TableRow>
      {hasDetails && (
        <TableRow>
          <TableCell sx={{ py: 0 }} colSpan={5}>
            <Collapse in={open} timeout="auto" unmountOnExit>
              <Stack direction="row" spacing={2} sx={{ py: 1.5, flexWrap: 'wrap' }}>
                <ValueBlock title="Vorher" value={c.oldValue} />
                <ValueBlock title="Nachher" value={c.newValue} />
              </Stack>
            </Collapse>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

export function Changes() {
  const { data, isLoading } = useQuery({
    queryKey: ['audit'],
    queryFn: async () => (await api.get<AuditEntry[]>('/audit', { params: { take: 500 } })).data,
  });

  const [type, setType] = useState('');
  const [action, setAction] = useState('');

  const objectTypes = useMemo(
    () => Array.from(new Set((data ?? []).map((c) => c.objectType))).sort(),
    [data],
  );

  const filtered = (data ?? []).filter(
    (c) => (!type || c.objectType === type) && (!action || c.action === action),
  );

  return (
    <Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ xs: 'stretch', sm: 'center' }}
        spacing={2} sx={{ mb: 2, flexWrap: 'wrap' }}>
        <Typography variant="h5">Änderungen</Typography>
        <Box sx={{ flex: 1 }} />
        <TextField select size="small" label="Objekttyp" value={type} sx={{ minWidth: 160 }}
          onChange={(e) => setType(e.target.value)}>
          <MenuItem value="">— alle —</MenuItem>
          {objectTypes.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
        </TextField>
        <TextField select size="small" label="Aktion" value={action} sx={{ minWidth: 150 }}
          onChange={(e) => setAction(e.target.value)}>
          <MenuItem value="">— alle —</MenuItem>
          {['CREATE', 'UPDATE', 'DELETE'].map((a) => <MenuItem key={a} value={a}>{actionLabel[a]}</MenuItem>)}
        </TextField>
      </Stack>
      <Card>
        <CardContent>
          {isLoading ? (
            <LinearProgress />
          ) : !filtered.length ? (
            <Typography variant="body2" color="text.secondary">
              {data?.length ? 'Keine Änderungen für diesen Filter.' : 'Noch keine Änderungen.'}
            </Typography>
          ) : (
            <ScrollTable size="small">
              <TableHead>
                <TableRow>
                  <TableCell padding="checkbox" />
                  <TableCell>Zeitpunkt</TableCell>
                  <TableCell>Objekt</TableCell>
                  <TableCell>Aktion</TableCell>
                  <TableCell>Benutzer</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filtered.map((c) => <ChangeRow key={c.id} c={c} />)}
              </TableBody>
            </ScrollTable>
          )}
        </CardContent>
      </Card>
    </Box>
  );
}
