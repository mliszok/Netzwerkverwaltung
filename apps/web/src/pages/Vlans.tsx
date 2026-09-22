import { useDeferredValue, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  IconButton,
  Stack,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import LanIcon from '@mui/icons-material/Lan';
import { queryKeys, useVlans } from '../api/queries';
import { useRole } from '../lib/useRole';
import { useCrudDialog } from '../lib/useCrudDialog';
import { usePersistentState } from '../lib/usePersistentState';
import { statusColors } from '../theme';
import { ScrollTable } from '../components/ScrollTable';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { EmptyState } from '../components/EmptyState';
import { EntityLink } from '../components/EntityLink';
import { TableSearch, matchesSearch } from '../components/TableSearch';
import { SavedViews, viewText } from '../components/SavedViews';
import { BulkVlanDialog } from '../components/vlan/BulkVlanDialog';
import type { Vlan } from '../types';

interface VlanForm {
  vlanId: string;
  name: string;
  color: string;
  description: string;
}

const EMPTY: VlanForm = { vlanId: '', name: '', color: statusColors.defaultVlan, description: '' };

function toForm(v: Vlan): VlanForm {
  return {
    vlanId: String(v.vlanId),
    name: v.name,
    color: v.color ?? statusColors.defaultVlan,
    description: v.description ?? '',
  };
}

export function Vlans() {
  const navigate = useNavigate();
  const { canWrite, canDelete } = useRole();
  const q = useVlans();

  const [search, setSearch] = usePersistentState<string>('nv_search_vlans', '');
  const deferredSearch = useDeferredValue(search);
  const filtered = useMemo(
    () => (q.data ?? []).filter((v) => matchesSearch(deferredSearch, [String(v.vlanId), v.name, v.description])),
    [q.data, deferredSearch],
  );

  // Sammelbearbeitung: Auswahl per Checkbox, Farbe/Beschreibung in einem Rutsch setzen.
  const [bulkIds, setBulkIds] = useState<Set<number>>(new Set());
  // `key` des Dialogs: jedes Öffnen beginnt wieder bei „unverändert".
  const [bulkDialog, setBulkDialog] = useState({ open: false, key: 0 });
  // Nur noch vorhandene VLANs zählen (ein zwischenzeitlich gelöschtes VLAN ließe den Sammelaufruf mit 404 scheitern).
  const selectedIds = useMemo(
    () => (q.data ?? []).filter((v) => bulkIds.has(v.id)).map((v) => v.id),
    [q.data, bulkIds],
  );
  // Aktuell sichtbare (gefilterte) VLANs – Bezugsmenge für „alle auswählen".
  const allChecked = filtered.length > 0 && filtered.every((v) => bulkIds.has(v.id));
  const someChecked = filtered.some((v) => bulkIds.has(v.id));
  const toggleBulk = (vlanDbId: number) =>
    setBulkIds((prev) => {
      const next = new Set(prev);
      if (next.has(vlanDbId)) next.delete(vlanDbId);
      else next.add(vlanDbId);
      return next;
    });
  const toggleBulkAll = () => setBulkIds(allChecked ? new Set() : new Set(filtered.map((v) => v.id)));

  const crud = useCrudDialog<Vlan, VlanForm>({
    endpoint: '/vlans',
    invalidate: [queryKeys.vlans.all, queryKeys.vlans.details],
    empty: EMPTY,
    toForm,
    // description: '' wird vom Hook zu null normalisiert (Feld lässt sich leeren).
    toPayload: (f) => ({ vlanId: Number(f.vlanId), name: f.name, color: f.color, description: f.description }),
    validate: (f) => {
      if (!f.vlanId.trim() || !f.name.trim()) return 'VLAN-ID und Name sind erforderlich.';
      const id = Number(f.vlanId);
      if (!Number.isInteger(id) || id < 1 || id > 4094) return 'VLAN-ID muss zwischen 1 und 4094 liegen.';
      return null;
    },
    entityLabel: 'VLAN',
  });
  const { form, patch } = crud;

  return (
    <Box>
      <PageHeader
        title="VLANs"
        filters={
          <>
            <TableSearch
              value={search}
              onChange={setSearch}
              placeholder="VLAN-ID, Name, Beschreibung …"
              label="VLANs durchsuchen"
            />
            <SavedViews scope="vlans" fields={{ search: viewText(search, setSearch) }} />
            {q.data && (
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                {filtered.length} von {q.data.length} VLANs
              </Typography>
            )}
          </>
        }
        actions={
          canWrite && (
            <>
              {selectedIds.length > 0 && (
                <>
                  <Button
                    variant="contained"
                    color="secondary"
                    startIcon={<DoneAllIcon />}
                    onClick={() => setBulkDialog((d) => ({ open: true, key: d.key + 1 }))}
                  >
                    Sammelbearbeitung ({selectedIds.length})
                  </Button>
                  <Button onClick={() => setBulkIds(new Set())}>Auswahl aufheben</Button>
                </>
              )}
              <Button variant="contained" startIcon={<AddIcon />} onClick={() => crud.open()}>
                Neues VLAN
              </Button>
            </>
          )
        }
      />
      <Card>
        <CardContent>
          <QueryState query={q}>
            {(vlans) =>
              vlans.length === 0 ? (
                <EmptyState
                  icon={<LanIcon fontSize="inherit" />}
                  title="Noch keine VLANs"
                  description="VLANs werden Ports als untagged/tagged zugewiesen und mit Subnetzen verknüpft."
                  action={
                    canWrite && (
                      <Button variant="contained" startIcon={<AddIcon />} onClick={() => crud.open()}>
                        Neues VLAN
                      </Button>
                    )
                  }
                />
              ) : filtered.length === 0 ? (
                <EmptyState variant="filtered" onResetFilter={() => setSearch('')} />
              ) : (
                <ScrollTable size="small" aria-label="VLANs">
                  <TableHead>
                    <TableRow>
                      {canWrite && (
                        <TableCell padding="checkbox">
                          <Checkbox
                            size="small"
                            checked={allChecked}
                            indeterminate={someChecked && !allChecked}
                            onChange={toggleBulkAll}
                            slotProps={{
                              input: { 'aria-label': 'Alle sichtbaren VLANs auswählen' },
                            }}
                          />
                        </TableCell>
                      )}
                      <TableCell>Farbe</TableCell>
                      <TableCell>VLAN-ID</TableCell>
                      <TableCell>Name</TableCell>
                      <TableCell>Beschreibung</TableCell>
                      <TableCell align="right">Ports</TableCell>
                      {canWrite && <TableCell align="right">Aktionen</TableCell>}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {filtered.map((v) => (
                      <TableRow key={v.id} hover sx={{ cursor: 'pointer' }} onClick={() => navigate(`/vlans/${v.id}`)}>
                        {canWrite && (
                          <TableCell padding="checkbox" onClick={(e) => e.stopPropagation()}>
                            <Checkbox
                              size="small"
                              checked={bulkIds.has(v.id)}
                              onChange={() => toggleBulk(v.id)}
                              slotProps={{
                                input: { 'aria-label': `VLAN ${v.vlanId} (${v.name}) auswählen` },
                              }}
                            />
                          </TableCell>
                        )}
                        <TableCell>
                          <Box sx={{ width: 20, height: 20, borderRadius: '50%', bgcolor: v.color }} aria-hidden />
                        </TableCell>
                        <TableCell>{v.vlanId}</TableCell>
                        <TableCell>
                          <EntityLink to={`/vlans/${v.id}`} fontWeight={600}>
                            {v.name}
                          </EntityLink>
                        </TableCell>
                        <TableCell>{v.description}</TableCell>
                        <TableCell align="right">
                          <Chip size="small" label={v._count?.ports ?? 0} />
                        </TableCell>
                        {canWrite && (
                          <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                            <Tooltip title="Bearbeiten">
                              <IconButton
                                size="small"
                                aria-label={`VLAN ${v.name} bearbeiten`}
                                onClick={() => crud.openEdit(v)}
                              >
                                <EditIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            {canDelete && (
                              <Tooltip title="Löschen">
                                <IconButton
                                  size="small"
                                  color="error"
                                  aria-label={`VLAN ${v.name} löschen`}
                                  onClick={() => crud.askRemove(v)}
                                >
                                  <DeleteIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </ScrollTable>
              )
            }
          </QueryState>
        </CardContent>
      </Card>

      <FormDialog {...crud.dialogProps} title={crud.isEdit ? 'VLAN bearbeiten' : 'Neues VLAN'}>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField
            label="VLAN-ID"
            type="number"
            value={form.vlanId}
            onChange={(e) => patch({ vlanId: e.target.value })}
            required
            fullWidth
            // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins erste Feld des gerade geöffneten Dialogs
            autoFocus
            slotProps={{
              htmlInput: { min: 1, max: 4094 },
            }}
          />
          <TextField
            label="Name"
            value={form.name}
            onChange={(e) => patch({ name: e.target.value })}
            required
            fullWidth
          />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <TextField
              label="Farbe"
              type="color"
              value={form.color}
              onChange={(e) => patch({ color: e.target.value })}
              sx={{ width: 80 }}
            />
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              {form.color}
            </Typography>
          </Box>
          <TextField
            label="Beschreibung"
            value={form.description}
            onChange={(e) => patch({ description: e.target.value })}
            multiline
            minRows={2}
            fullWidth
          />
        </Stack>
      </FormDialog>

      <BulkVlanDialog
        key={bulkDialog.key}
        open={bulkDialog.open}
        onClose={() => setBulkDialog((d) => ({ ...d, open: false }))}
        ids={selectedIds}
        onDone={() => setBulkIds(new Set())}
      />

      <ConfirmDialog
        {...crud.confirmProps}
        title="VLAN löschen"
        confirmLabel="Löschen"
        message={
          crud.toDelete
            ? `VLAN ${crud.toDelete.vlanId} (${crud.toDelete.name}) wirklich löschen?` +
              (crud.toDelete._count?.ports ? ` Es sind noch ${crud.toDelete._count.ports} Ports zugeordnet.` : '')
            : ''
        }
      />
    </Box>
  );
}
