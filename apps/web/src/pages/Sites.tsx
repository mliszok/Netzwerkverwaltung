import { createContext, useContext, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Box, Button, Card, CardContent, Chip, Collapse, IconButton, LinearProgress, List,
  ListItemButton, ListItemText, Stack, TextField, Tooltip, Typography,
} from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import ChevronRight from '@mui/icons-material/ChevronRight';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import { api } from '../api/client';
import { useAuth } from '../store/auth';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { countLabel, errorMessage } from '../lib/format';
import type { Building, Floor, Room, Site } from '../types';

type Kind = 'site' | 'building' | 'floor' | 'room';

const ENDPOINT: Record<Kind, string> = {
  site: '/sites',
  building: '/buildings',
  floor: '/floors',
  room: '/rooms',
};

const LABEL: Record<Kind, string> = {
  site: 'Standort',
  building: 'Gebäude',
  floor: 'Etage',
  room: 'Raum',
};

// Feldname des Eltern-Fremdschlüssels beim Anlegen eines Kindes
const PARENT_KEY: Partial<Record<Kind, 'siteId' | 'buildingId' | 'floorId'>> = {
  building: 'siteId',
  floor: 'buildingId',
  room: 'floorId',
};

interface FormFields {
  name: string;
  address: string;
  level: string;
  description: string;
}
const EMPTY: FormFields = { name: '', address: '', level: '', description: '' };

interface DialogState {
  kind: Kind;
  mode: 'create' | 'edit';
  id?: number;
  parentId?: number;
}

interface DeleteState {
  kind: Kind;
  id: number;
  name: string;
}

interface SitesCtx {
  canWrite: boolean;
  canDelete: boolean;
  openCreate: (kind: Kind, parentId?: number) => void;
  openEdit: (kind: Kind, entity: { id: number } & Partial<FormFields & { name: string }>) => void;
  confirmDelete: (state: DeleteState) => void;
}
const Ctx = createContext<SitesCtx | null>(null);
const useCtx = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error('SitesCtx fehlt');
  return c;
};

/** Kleiner Aktions-Block (Hinzufügen / Bearbeiten / Löschen), der bei Hover sichtbar wird. */
function RowActions({
  childKind, parentId, editKind, entity, deletable,
}: {
  childKind?: Kind;
  parentId?: number;
  editKind: Kind;
  entity: { id: number; name: string } & Partial<FormFields>;
  deletable: boolean;
}) {
  const { canWrite, canDelete, openCreate, openEdit, confirmDelete } = useCtx();
  if (!canWrite) return null;
  return (
    <Box sx={{ display: 'flex', gap: 0.25 }} onClick={(e) => e.stopPropagation()}>
      {childKind && (
        <Tooltip title={`${LABEL[childKind]} hinzufügen`}>
          <IconButton size="small" onClick={() => openCreate(childKind, parentId)}>
            <AddIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
      <Tooltip title="Bearbeiten">
        <IconButton size="small" onClick={() => openEdit(editKind, entity)}>
          <EditIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      {canDelete && deletable && (
        <Tooltip title="Löschen">
          <IconButton
            size="small"
            color="error"
            onClick={() => confirmDelete({ kind: editKind, id: entity.id, name: entity.name })}
          >
            <DeleteIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
    </Box>
  );
}

function RoomRow({ room }: { room: Room }) {
  const navigate = useNavigate();
  return (
    <ListItemButton sx={{ pl: 8 }} onClick={() => navigate(`/rooms/${room.id}`)}>
      <ListItemText primary={`🚪 ${room.name}`} secondary={room.description ?? undefined} />
      {room._count && (
        <Box sx={{ display: 'flex', gap: 0.5, mr: 1 }}>
          <Chip size="small" label={`${room._count.racks} Racks`} />
          <Chip size="small" label={`${room._count.outlets} Dosen`} />
          <Chip size="small" label={`${room._count.devices} Geräte`} />
        </Box>
      )}
      <RowActions
        editKind="room"
        entity={{ id: room.id, name: room.name, description: room.description ?? '' }}
        deletable
      />
    </ListItemButton>
  );
}

function FloorRow({ floor }: { floor: Floor }) {
  const [open, setOpen] = useState(false);
  const { data } = useQuery({
    queryKey: ['floor', floor.id],
    queryFn: async () => (await api.get<Floor>(`/floors/${floor.id}`)).data,
    enabled: open,
  });
  return (
    <>
      <ListItemButton sx={{ pl: 6 }} onClick={() => setOpen((o) => !o)}>
        {open ? <ExpandMore /> : <ChevronRight />}
        <ListItemText primary={`🏢 ${floor.name}`} secondary={countLabel(floor._count?.rooms ?? 0, 'Raum', 'Räume')} />
        <RowActions
          childKind="room"
          parentId={floor.id}
          editKind="floor"
          entity={{ id: floor.id, name: floor.name, level: floor.level != null ? String(floor.level) : '' }}
          deletable
        />
      </ListItemButton>
      <Collapse in={open} unmountOnExit>
        <List dense disablePadding>
          {data?.rooms?.map((r) => <RoomRow key={r.id} room={r} />)}
        </List>
      </Collapse>
    </>
  );
}

function BuildingRow({ building }: { building: Building }) {
  const [open, setOpen] = useState(false);
  const { data } = useQuery({
    queryKey: ['building', building.id],
    queryFn: async () => (await api.get<Building>(`/buildings/${building.id}`)).data,
    enabled: open,
  });
  return (
    <>
      <ListItemButton sx={{ pl: 4 }} onClick={() => setOpen((o) => !o)}>
        {open ? <ExpandMore /> : <ChevronRight />}
        <ListItemText primary={`🏬 ${building.name}`} secondary={countLabel(building._count?.floors ?? 0, 'Etage', 'Etagen')} />
        <RowActions
          childKind="floor"
          parentId={building.id}
          editKind="building"
          entity={{ id: building.id, name: building.name }}
          deletable
        />
      </ListItemButton>
      <Collapse in={open} unmountOnExit>
        <List dense disablePadding>
          {data?.floors?.map((f) => <FloorRow key={f.id} floor={f} />)}
        </List>
      </Collapse>
    </>
  );
}

function SiteRow({ site, isFirst, isLast, onMove }: {
  site: Site;
  isFirst: boolean;
  isLast: boolean;
  onMove: (siteId: number, dir: -1 | 1) => void;
}) {
  const { canWrite } = useCtx();
  const [open, setOpen] = useState(false);
  const { data } = useQuery({
    queryKey: ['site', site.id],
    queryFn: async () => (await api.get<Site>(`/sites/${site.id}`)).data,
    enabled: open,
  });
  return (
    <>
      <ListItemButton onClick={() => setOpen((o) => !o)}>
        <IconButton size="small">{open ? <ExpandMore /> : <ChevronRight />}</IconButton>
        <ListItemText
          primary={`📍 ${site.name}`}
          secondary={site.address ?? `${site._count?.buildings ?? 0} Gebäude`}
        />
        {canWrite && (
          <Box sx={{ display: 'flex', gap: 0.25, mr: 0.5 }} onClick={(e) => e.stopPropagation()}>
            <Tooltip title="Nach oben">
              <span>
                <IconButton size="small" disabled={isFirst} onClick={() => onMove(site.id, -1)}>
                  <ArrowUpwardIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title="Nach unten">
              <span>
                <IconButton size="small" disabled={isLast} onClick={() => onMove(site.id, 1)}>
                  <ArrowDownwardIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          </Box>
        )}
        <RowActions
          childKind="building"
          parentId={site.id}
          editKind="site"
          entity={{ id: site.id, name: site.name, address: site.address ?? '' }}
          deletable
        />
      </ListItemButton>
      <Collapse in={open} unmountOnExit>
        <List dense disablePadding>
          {data?.buildings?.map((b) => <BuildingRow key={b.id} building={b} />)}
        </List>
      </Collapse>
    </>
  );
}

export function Sites() {
  const role = useAuth((s) => s.user?.role);
  const canWrite = role === 'ADMIN' || role === 'TECHNICIAN';
  const canDelete = role === 'ADMIN';
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['sites'],
    queryFn: async () => (await api.get<Site[]>('/sites')).data,
  });

  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [form, setForm] = useState<FormFields>(EMPTY);
  const [formError, setFormError] = useState<string>();
  const [del, setDel] = useState<DeleteState | null>(null);
  const [delError, setDelError] = useState<string>();

  // Alle Standort-bezogenen Queries neu laden (Baum kann beliebig tief offen sein).
  const invalidateTree = () =>
    qc.invalidateQueries({
      predicate: (q) => ['sites', 'site', 'building', 'floor'].includes(q.queryKey[0] as string),
    });

  const ctx: SitesCtx = {
    canWrite,
    canDelete,
    openCreate: (kind, parentId) => {
      setForm(EMPTY);
      setFormError(undefined);
      setDialog({ kind, mode: 'create', parentId });
    },
    openEdit: (kind, entity) => {
      setForm({
        name: entity.name ?? '',
        address: (entity as Partial<FormFields>).address ?? '',
        level: (entity as Partial<FormFields>).level ?? '',
        description: (entity as Partial<FormFields>).description ?? '',
      });
      setFormError(undefined);
      setDialog({ kind, mode: 'edit', id: entity.id });
    },
    confirmDelete: (state) => {
      setDelError(undefined);
      setDel(state);
    },
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!dialog) return;
      const { kind, mode, id, parentId } = dialog;
      const payload: Record<string, unknown> = { name: form.name.trim() };
      if (kind === 'site') payload.address = form.address.trim() || undefined;
      if (kind === 'room') payload.description = form.description.trim() || undefined;
      if (kind === 'floor') payload.level = form.level.trim() === '' ? undefined : Number(form.level);
      if (mode === 'create') {
        const pk = PARENT_KEY[kind];
        if (pk && parentId != null) payload[pk] = parentId;
        await api.post(ENDPOINT[kind], payload);
      } else {
        await api.patch(`${ENDPOINT[kind]}/${id}`, payload);
      }
    },
    onSuccess: async () => {
      await invalidateTree();
      setDialog(null);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!del) return;
      await api.delete(`${ENDPOINT[del.kind]}/${del.id}`);
    },
    onSuccess: async () => {
      await invalidateTree();
      setDel(null);
    },
    onError: (e) => setDelError(errorMessage(e)),
  });

  // Standort-Reihenfolge ändern: betroffenen Standort mit dem Nachbarn tauschen
  // und die komplette ID-Reihenfolge ans Backend schicken.
  const reorderMutation = useMutation({
    mutationFn: async (ids: number[]) => { await api.patch('/sites/reorder', { ids }); },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['sites'] }),
  });
  const moveSite = (siteId: number, dir: -1 | 1) => {
    if (!data) return;
    const ids = data.map((s) => s.id);
    const i = ids.indexOf(siteId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    reorderMutation.mutate(ids);
  };

  const handleSubmit = async () => {
    setFormError(undefined);
    if (!form.name.trim()) {
      setFormError('Name ist erforderlich.');
      return;
    }
    if (dialog?.kind === 'floor' && form.level.trim() !== '' && !Number.isInteger(Number(form.level))) {
      setFormError('Etagen-Ebene muss eine ganze Zahl sein.');
      return;
    }
    await saveMutation.mutateAsync();
  };

  const dialogTitle = dialog
    ? `${LABEL[dialog.kind]} ${dialog.mode === 'create' ? 'anlegen' : 'bearbeiten'}`
    : '';

  return (
    <Ctx.Provider value={ctx}>
      <Box>
        <Stack direction="row" alignItems="center" sx={{ mb: 2 }}>
          <Typography variant="h5">Standorte</Typography>
          <Box sx={{ flex: 1 }} />
          {canWrite && (
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => ctx.openCreate('site')}>
              Neuer Standort
            </Button>
          )}
        </Stack>
        <Card>
          <CardContent>
            {isLoading ? (
              <LinearProgress />
            ) : (
              <List>
                {data?.map((s, i) => (
                  <SiteRow
                    key={s.id}
                    site={s}
                    isFirst={i === 0}
                    isLast={i === (data.length - 1)}
                    onMove={moveSite}
                  />
                ))}
              </List>
            )}
          </CardContent>
        </Card>

        <FormDialog
          open={dialog !== null}
          title={dialogTitle}
          onSubmit={handleSubmit}
          onCancel={() => setDialog(null)}
          loading={saveMutation.isPending}
          error={formError}
        >
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField
              label="Name"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              required
              fullWidth
              autoFocus
            />
            {dialog?.kind === 'site' && (
              <TextField
                label="Adresse"
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                fullWidth
              />
            )}
            {dialog?.kind === 'floor' && (
              <TextField
                label="Ebene"
                type="number"
                value={form.level}
                onChange={(e) => setForm((f) => ({ ...f, level: e.target.value }))}
                fullWidth
              />
            )}
            {dialog?.kind === 'room' && (
              <TextField
                label="Beschreibung"
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                multiline
                minRows={2}
                fullWidth
              />
            )}
          </Stack>
        </FormDialog>

        <ConfirmDialog
          open={del !== null}
          title={del ? `${LABEL[del.kind]} löschen` : ''}
          message={del ? `${LABEL[del.kind]} „${del.name}" wirklich löschen? Untergeordnete Elemente müssen ggf. vorher entfernt werden.` : ''}
          destructive
          confirmLabel="Löschen"
          loading={deleteMutation.isPending}
          error={delError}
          onConfirm={() => deleteMutation.mutateAsync()}
          onCancel={() => setDel(null)}
        />
      </Box>
    </Ctx.Provider>
  );
}
