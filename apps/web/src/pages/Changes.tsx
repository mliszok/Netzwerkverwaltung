import { useMemo, useState } from 'react';
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Collapse,
  IconButton,
  MenuItem,
  Stack,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { ScrollTable } from '../components/ScrollTable';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { EntityLink } from '../components/EntityLink';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { EmptyState } from '../components/EmptyState';
import { formatDateTime } from '../lib/format';
import { AUDIT_ACTIONS, auditObjectTypeLabel, auditActionColor, auditActionLabel, labelAuditObjectType } from '../lib/labels';
import type { AuditEntry } from '../types';
import { systemUpdateLabel } from '../lib/auditText';

function ValueBlock({ title, value }: { title: string; value: unknown }) {
  if (value == null) return null;
  return (
    <Box sx={{ minWidth: 220 }}>
      <Typography
        variant="caption"
        sx={{
          color: 'text.secondary',
        }}
      >
        {title}
      </Typography>
      <Box
        component="pre"
        sx={{
          m: 0,
          mt: 0.5,
          p: 1,
          borderRadius: 1,
          bgcolor: 'action.hover',
          fontSize: 12,
          fontFamily: 'monospace',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        }}
      >
        {JSON.stringify(value, null, 2)}
      </Box>
    </Box>
  );
}

function ChangeRow({ c }: { c: AuditEntry }) {
  const before = c.oldValue && typeof c.oldValue === 'object' ? c.oldValue as Record<string, unknown> : {};
  const after = c.newValue && typeof c.newValue === 'object' ? c.newValue as Record<string, unknown> : {};
  const name = String(after.name ?? after.hostname ?? after.title ?? after.label ?? before.name ?? before.hostname ?? before.title ?? before.label ?? '#' + c.objectId);
  const route = ({ Devices: 'devices', Racks: 'racks', Switches: 'switches', Outlets: 'outlets', PatchPanels: 'patchpanels', PatchPlans: 'patchplans', Rooms: 'rooms', Vlans: 'vlans' } as Record<string, string>)[c.objectType];
  const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
  const [open, setOpen] = useState(false);
  const hasDetails = c.oldValue != null || c.newValue != null;
  return (
    <>
      <TableRow hover sx={{ '& > *': { borderBottom: hasDetails && open ? 'unset' : undefined } }}>
        <TableCell padding="checkbox">
          {hasDetails && (
            <IconButton
              size="small"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              aria-label={open ? 'Details ausblenden' : 'Details anzeigen'}
            >
              {open ? <KeyboardArrowUpIcon fontSize="small" /> : <KeyboardArrowDownIcon fontSize="small" />}
            </IconButton>
          )}
        </TableCell>
        <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDateTime(c.createdAt)}</TableCell>
        <TableCell>
          {systemUpdateLabel(c) ?? <>{labelAuditObjectType(c.objectType)}: {route && /^\d+$/.test(c.objectId) ? <EntityLink to={'/' + route + '/' + c.objectId}>{name}</EntityLink> : name}</>}
        </TableCell>
        <TableCell>
          <Chip
            size="small"
            color={auditActionColor[c.action] ?? 'default'}
            label={auditActionLabel[c.action] ?? c.action}
          />
        </TableCell>
        <TableCell>{c.user?.name ?? 'System'}</TableCell>
      </TableRow>
      {hasDetails && (
        <TableRow>
          <TableCell sx={{ py: 0 }} colSpan={5}>
            <Collapse in={open} timeout="auto" unmountOnExit>
              <Box sx={{ py: 1 }}>{fields.map(field => <Typography key={field} variant="body2"><strong>{field}</strong>: {JSON.stringify(before[field] ?? null)} → {JSON.stringify(after[field] ?? null)}</Typography>)}</Box>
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
  const [type, setType] = useState('');
  const [action, setAction] = useState('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const pages = useInfiniteQuery({
    queryKey: ['audit', { type, action, search, from, to }],
    initialPageParam: undefined as number | undefined,
    queryFn: async ({ pageParam }) => (await api.get<AuditEntry[]>('/audit', { params: { take: 100, beforeId: pageParam, objectType: type || undefined, action: action || undefined, q: search || undefined, from: from ? from + 'T00:00:00.000Z' : undefined, to: to ? to + 'T23:59:59.999Z' : undefined } })).data,
    getNextPageParam: last => last.length === 100 ? last[last.length - 1]?.id : undefined,
  });
  const data = pages.data?.pages.flat();
  const q = { ...pages, data };

  const objectTypes = useMemo(
    () =>
      Array.from(new Set([...Object.keys(auditObjectTypeLabel), ...(data ?? []).map((c) => c.objectType)])).sort((a, b) =>
        labelAuditObjectType(a).localeCompare(labelAuditObjectType(b)),
      ),
    [data],
  );

  const filtered = useMemo(
    () => (data ?? []).filter((c) => (!type || c.objectType === type) && (!action || c.action === action)),
    [data, type, action],
  );
  const filterActive = !!type || !!action;

  return (
    <Box>
      <PageHeader
        title="Änderungen"
        subtitle="Änderungsprotokoll (Audit-Log) des aktuellen Mandanten"
        filters={
          <>
            <TextField size="small" label="Objekt / Name / Benutzer" value={search} onChange={e => setSearch(e.target.value)} />
            <TextField type="date" size="small" label="Von" value={from} onChange={e => setFrom(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
            <TextField type="date" size="small" label="Bis" value={to} onChange={e => setTo(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
            <TextField
              select
              size="small"
              label="Objekttyp"
              value={type}
              sx={{ minWidth: 180 }}
              onChange={(e) => setType(e.target.value)}
            >
              <MenuItem value="">— alle —</MenuItem>
              {objectTypes.map((t) => (
                <MenuItem key={t} value={t}>
                  {labelAuditObjectType(t)}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              size="small"
              label="Aktion"
              value={action}
              sx={{ minWidth: 150 }}
              onChange={(e) => setAction(e.target.value)}
            >
              <MenuItem value="">— alle —</MenuItem>
              {AUDIT_ACTIONS.map((a) => (
                <MenuItem key={a} value={a}>
                  {auditActionLabel[a]}
                </MenuItem>
              ))}
            </TextField>
            {data && (
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                {filtered.length} von {data.length} Einträgen
              </Typography>
            )}
          </>
        }
      />
      <Card>
        <CardContent>
          <Typography variant="body2" sx={{ mb: 1 }}>{data?.length ?? 0} geladene Treffer. Filter werden serverseitig auf den gesamten verfuegbaren Verlauf angewendet.</Typography>
          <QueryState query={q}>
            {(entries) =>
              !filtered.length ? (
                entries.length === 0 ? (
                  <EmptyState
                    title="Noch keine Änderungen"
                    description="Anlegen, Bearbeiten, Löschen sowie Exporte (Sicherungen) werden hier protokolliert."
                  />
                ) : (
                  <EmptyState
                    variant="filtered"
                    onResetFilter={() => {
                      setType('');
                      setAction('');
                    }}
                  />
                )
              ) : (
                <ScrollTable size="small" aria-label="Änderungen">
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
                    {filtered.map((c) => (
                      <ChangeRow key={c.id} c={c} />
                    ))}
                  </TableBody>
                </ScrollTable>
              )
            }
          </QueryState>
          {filterActive && filtered.length > 0 && (
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
                display: 'block',
                mt: 1,
              }}
            >
              Filter aktiv – {filtered.length} Einträge angezeigt.
            </Typography>
          )}
          <Button disabled={!pages.hasNextPage || pages.isFetchingNextPage} onClick={() => void pages.fetchNextPage()}>{pages.isFetchingNextPage ? "Lade ..." : pages.hasNextPage ? "Weitere 100 laden" : "Alle Treffer geladen"}</Button>
        </CardContent>
      </Card>
    </Box>
  );
}
