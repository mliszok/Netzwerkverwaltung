import { useMemo, useState } from 'react';
import {
  Box,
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
import { useAuditLog } from '../api/queries';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { EmptyState } from '../components/EmptyState';
import { formatDateTime } from '../lib/format';
import { AUDIT_ACTIONS, auditActionColor, auditActionLabel, labelAuditObjectType } from '../lib/labels';
import type { AuditEntry } from '../types';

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
          {labelAuditObjectType(c.objectType)} #{c.objectId}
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
  const q = useAuditLog(500);
  const data = q.data;

  const [type, setType] = useState('');
  const [action, setAction] = useState('');

  const objectTypes = useMemo(
    () =>
      Array.from(new Set((data ?? []).map((c) => c.objectType))).sort((a, b) =>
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
        </CardContent>
      </Card>
    </Box>
  );
}
