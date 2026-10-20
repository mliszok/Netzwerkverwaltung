import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useSearchParams, Link as RouterLink } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Collapse,
  IconButton,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Skeleton,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import ChevronRight from '@mui/icons-material/ChevronRight';
import AddIcon from '@mui/icons-material/Add';
import PlaylistAddIcon from '@mui/icons-material/PlaylistAdd';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import PlaceIcon from '@mui/icons-material/Place';
import ApartmentIcon from '@mui/icons-material/Apartment';
import LayersIcon from '@mui/icons-material/Layers';
import MeetingRoomIcon from '@mui/icons-material/MeetingRoom';
import { api } from '../api/client';
import { queryKeys, useSites } from '../api/queries';
import { useRole } from '../lib/useRole';
import { useAuth } from '../store/auth';
import { useCrudDialog } from '../lib/useCrudDialog';
import { countLabel, errorMessage } from '../lib/format';
import { toast } from '../lib/toast';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { EmptyState } from '../components/EmptyState';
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

/** Klapp-Schlüssel eines Baum-Knotens (für „nach dem Anlegen aufklappen"). */
const nodeKey = (kind: Kind, id: number) => `${kind}:${id}`;

interface FormFields {
  kind: Kind;
  parentId?: number;
  name: string;
  address: string;
  level: string;
  description: string;
}
const EMPTY: FormFields = { kind: 'site', name: '', address: '', level: '', description: '' };

/** Einheitliche Sicht auf einen Baum-Knoten für Bearbeiten/Löschen. */
interface TreeEntity {
  id: number;
  kind: Kind;
  name: string;
  address?: string | null;
  level?: number | null;
  description?: string | null;
  _count?: Record<string, number>;
}

interface BulkState {
  kind: 'floor' | 'room';
  parentId: number;
  parentName: string;
}

/**
 * Beschreibt, was ein Löschvorgang wirklich bewirkt: Standort, Gebäude und Etage
 * kaskadieren serverseitig bis zum Raum; Racks, Datendosen und Geräte bleiben
 * erhalten, verlieren aber ihren Raumbezug. Die Zähler stammen aus `_count`.
 */
function deleteImpact(kind: Kind, count?: Record<string, number>): string {
  const c = count ?? {};
  const n = (v: number | undefined, one: string, many: string) => `${v ?? 0} ${v === 1 ? one : many}`;
  const orphanNote = 'Racks, Datendosen und Geräte darin bleiben erhalten, verlieren aber ihren Raumbezug.';
  switch (kind) {
    case 'site':
      return `Alle untergeordneten Gebäude (${c.buildings ?? 0}), Etagen und Räume werden mitgelöscht. ${orphanNote}`;
    case 'building':
      return `Alle untergeordneten Etagen (${c.floors ?? 0}) und Räume werden mitgelöscht. ${orphanNote}`;
    case 'floor':
      return `Alle untergeordneten Räume (${c.rooms ?? 0}) werden mitgelöscht. ${orphanNote}`;
    case 'room':
      return `${n(c.racks, 'Rack', 'Racks')}, ${n(c.outlets, 'Datendose', 'Datendosen')} und ${n(c.devices, 'Gerät', 'Geräte')} verlieren ihren Raumbezug (sie bleiben erhalten).`;
    default:
      return '';
  }
}

interface SitesCtx {
  canWrite: boolean;
  canDelete: boolean;
  isOpen: (key: string) => boolean;
  toggle: (key: string) => void;
  openCreate: (kind: Kind, parentId?: number) => void;
  openBulk: (state: BulkState) => void;
  openEdit: (entity: TreeEntity) => void;
  confirmDelete: (entity: TreeEntity) => void;
}
const Ctx = createContext<SitesCtx | null>(null);
const useCtx = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error('SitesCtx fehlt');
  return c;
};

/** Aktions-Block (Hinzufügen / Mehrfach anlegen / Bearbeiten / Löschen). */
function RowActions({
  childKind,
  bulk,
  editEntity,
  extra,
}: {
  childKind?: Kind;
  bulk?: BulkState;
  editEntity: TreeEntity;
  /** Zusätzliche Schaltflächen links (z. B. Sortierpfeile). */
  extra?: React.ReactNode;
}) {
  const { canWrite, canDelete, openCreate, openBulk, openEdit, confirmDelete } = useCtx();
  if (!canWrite) return null;
  return (
    <Box sx={{ display: 'flex', gap: 0.25 }}>
      {extra}
      {childKind && (
        <Tooltip title={`${LABEL[childKind]} hinzufügen`}>
          <IconButton
            size="small"
            aria-label={`${LABEL[childKind]} unter ${editEntity.name} hinzufügen`}
            onClick={() => openCreate(childKind, editEntity.id)}
          >
            <AddIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
      {bulk && (
        <Tooltip title={bulk.kind === 'floor' ? 'Mehrere Etagen anlegen' : 'Mehrere Räume anlegen'}>
          <IconButton
            size="small"
            aria-label={
              bulk.kind === 'floor'
                ? `Mehrere Etagen in ${bulk.parentName} anlegen`
                : `Mehrere Räume in ${bulk.parentName} anlegen`
            }
            onClick={() => openBulk(bulk)}
          >
            <PlaylistAddIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
      <Tooltip title="Bearbeiten">
        <IconButton
          size="small"
          aria-label={`${LABEL[editEntity.kind]} ${editEntity.name} bearbeiten`}
          onClick={() => openEdit(editEntity)}
        >
          <EditIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      {canDelete && (
        <Tooltip title="Löschen">
          <IconButton
            size="small"
            color="error"
            aria-label={`${LABEL[editEntity.kind]} ${editEntity.name} löschen`}
            onClick={() => confirmDelete(editEntity)}
          >
            <DeleteIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
    </Box>
  );
}

/** Inhalt und Aktionen belegen eigene Spalten statt sich absolut zu überlagern. */
function TreeRow({ children, actions, viewAction }: { children: React.ReactNode; actions: React.ReactNode; viewAction?: React.ReactNode }) {
  const { canWrite } = useCtx();
  return (
    <ListItem
      disablePadding
      sx={{
        display: 'grid',
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: canWrite || viewAction ? 'minmax(0, 1fr) auto' : 'minmax(0, 1fr)' },
        '& > .MuiListItemButton-root': { minWidth: 0, pr: 2 },
        '& .MuiListItemText-root': { minWidth: 0, overflowWrap: 'anywhere' },
      }}
    >
      {children}
      {(canWrite || viewAction) && <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 1, justifySelf: 'end', mr: 2, pb: { xs: 0.5, sm: 0 } }}>{viewAction}{canWrite && actions}</Box>}
    </ListItem>
  );
}

function RoomRow({ room }: { room: Room }) {
  return (
    <TreeRow
      actions={
        <RowActions
          editEntity={{
            id: room.id,
            kind: 'room',
            name: room.name,
            description: room.description ?? '',
            _count: room._count,
          }}
        />
      }
    >
      <ListItemButton component={RouterLink} to={`/rooms/${room.id}`} sx={{ pl: { xs: 6, sm: 10 } }}>
        <ListItemIcon sx={{ minWidth: 32 }}>
          <MeetingRoomIcon fontSize="small" color="action" />
        </ListItemIcon>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.5, minWidth: 0, flex: 1 }}>
          <ListItemText primary={room.name} secondary={room.description ?? undefined} sx={{ flex: '1 1 160px' }} />
          {room._count && (
            <Box sx={{ display: { xs: 'none', md: 'flex' }, flexWrap: 'wrap', gap: 0.5 }}>
              <Chip size="small" label={`${room._count.racks} Racks`} />
              <Chip size="small" label={`${room._count.outlets} Dosen`} />
              <Chip size="small" label={`${room._count.devices} Geräte`} />
            </Box>
          )}
        </Box>
      </ListItemButton>
    </TreeRow>
  );
}

function TreeSkeleton({ pl }: { pl: number }) {
  return <Skeleton variant="text" height={36} sx={{ ml: pl, mr: 2 }} />;
}

function FloorRow({ floor }: { floor: Floor }) {
  const { isOpen, toggle } = useCtx();
  const key = nodeKey('floor', floor.id);
  const open = isOpen(key);
  const { data, isLoading, isError, error } = useQuery({
    queryKey: queryKeys.floors.detail(floor.id),
    queryFn: async () => (await api.get<Floor>(`/floors/${floor.id}`)).data,
    enabled: open,
  });
  return (
    <>
      <TreeRow
        viewAction={<Button size="small" component={RouterLink} to={`/buildings/${floor.buildingId}/plans?floorId=${floor.id}`}>Etagenplan</Button>}
        actions={
          <RowActions
            childKind="room"
            bulk={{ kind: 'room', parentId: floor.id, parentName: floor.name }}
            editEntity={{
              id: floor.id,
              kind: 'floor',
              name: floor.name,
              level: floor.level ?? null,
              _count: floor._count,
            }}
          />
        }
      >
        <ListItemButton sx={{ pl: { xs: 4, sm: 6 } }} id={key.replace(':', '-')} onClick={() => toggle(key)} aria-expanded={open}>
          {open ? <ExpandMore fontSize="small" /> : <ChevronRight fontSize="small" />}
          <ListItemIcon sx={{ minWidth: 32, ml: 0.5 }}>
            <LayersIcon fontSize="small" color="action" />
          </ListItemIcon>
          <ListItemText
            primary={floor.name}
            secondary={[
              floor.level != null ? `Ebene ${floor.level}` : null,
              countLabel(floor._count?.rooms ?? 0, 'Raum', 'Räume'),
            ]
              .filter(Boolean)
              .join(' · ')}
          />
        </ListItemButton>
      </TreeRow>
      <Collapse in={open} unmountOnExit>
        <List dense disablePadding>
          {isLoading && <TreeSkeleton pl={10} />}
          {isError && (
            <Alert severity="error" sx={{ ml: 10, mr: 2, my: 0.5 }}>
              {errorMessage(error)}
            </Alert>
          )}
          {data && (data.rooms?.length ?? 0) === 0 && (
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
                pl: 10,
                py: 0.75,
              }}
            >
              Noch keine Räume.
            </Typography>
          )}
          {data?.rooms?.map((r) => (
            <RoomRow key={r.id} room={r} />
          ))}
        </List>
      </Collapse>
    </>
  );
}

function BuildingRow({ building }: { building: Building }) {
  const { isOpen, toggle } = useCtx();
  const key = nodeKey('building', building.id);
  const open = isOpen(key);
  const { data, isLoading, isError, error } = useQuery({
    queryKey: queryKeys.buildings.detail(building.id),
    queryFn: async () => (await api.get<Building>(`/buildings/${building.id}`)).data,
    enabled: open,
  });
  return (
    <>
      <TreeRow
        viewAction={<Button size="small" component={RouterLink} to={`/buildings/${building.id}/plans`}>Gebäudepläne</Button>}
        actions={
          <RowActions
            childKind="floor"
            bulk={{ kind: 'floor', parentId: building.id, parentName: building.name }}
            editEntity={{ id: building.id, kind: 'building', name: building.name, _count: building._count }}
          />
        }
      >
        <ListItemButton id={key.replace(':', '-')} sx={{ pl: { xs: 3, sm: 4 } }} onClick={() => toggle(key)} aria-expanded={open}>
          {open ? <ExpandMore fontSize="small" /> : <ChevronRight fontSize="small" />}
          <ListItemIcon sx={{ minWidth: 32, ml: 0.5 }}>
            <ApartmentIcon fontSize="small" color="action" />
          </ListItemIcon>
          <ListItemText
            primary={building.name}
            secondary={countLabel(building._count?.floors ?? 0, 'Etage', 'Etagen')}
          />
        </ListItemButton>
      </TreeRow>
      <Collapse in={open} unmountOnExit>
        <List dense disablePadding>
          {isLoading && <TreeSkeleton pl={6} />}
          {isError && (
            <Alert severity="error" sx={{ ml: 6, mr: 2, my: 0.5 }}>
              {errorMessage(error)}
            </Alert>
          )}
          {data && (data.floors?.length ?? 0) === 0 && (
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
                pl: 6,
                py: 0.75,
              }}
            >
              Noch keine Etagen.
            </Typography>
          )}
          {data?.floors?.map((f) => (
            <FloorRow key={f.id} floor={f} />
          ))}
        </List>
      </Collapse>
    </>
  );
}

function SiteRow({
  site,
  isFirst,
  isLast,
  onMove,
}: {
  site: Site;
  isFirst: boolean;
  isLast: boolean;
  onMove: (siteId: number, dir: -1 | 1) => void;
}) {
  const parentContext = useCtx();
  const user = useAuth(s => s.user);
  const { canWrite, isOpen, toggle } = parentContext;
  const editable = canWrite && (user?.role !== 'SITE_ADMIN' || !!user.managedSiteIds?.includes(site.id));
  const key = nodeKey('site', site.id);
  const open = isOpen(key);
  const { data, isLoading, isError, error } = useQuery({
    queryKey: queryKeys.sites.detail(site.id),
    queryFn: async () => (await api.get<Site>(`/sites/${site.id}`)).data,
    enabled: open,
  });
  const moveButtons = canWrite && user?.role !== 'SITE_ADMIN' && (
    <>
      <Tooltip title="Nach oben">
        <span>
          <IconButton
            size="small"
            disabled={isFirst}
            aria-label={`${site.name} nach oben verschieben`}
            onClick={() => onMove(site.id, -1)}
          >
            <ArrowUpwardIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title="Nach unten">
        <span>
          <IconButton
            size="small"
            disabled={isLast}
            aria-label={`${site.name} nach unten verschieben`}
            onClick={() => onMove(site.id, 1)}
          >
            <ArrowDownwardIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
    </>
  );
  return (
    <Ctx.Provider value={{ ...parentContext, canWrite: editable }}>
      <TreeRow
        actions={
          <RowActions
            childKind="building"
            editEntity={{
              id: site.id,
              kind: 'site',
              name: site.name,
              address: site.address ?? '',
              _count: site._count,
            }}
            extra={moveButtons}
          />
        }
      >
        <ListItemButton id={key.replace(':', '-')} onClick={() => toggle(key)} aria-expanded={open}>
          {open ? <ExpandMore /> : <ChevronRight />}
          <ListItemIcon sx={{ minWidth: 36, ml: 0.5 }}>
            <PlaceIcon color="primary" />
          </ListItemIcon>
          <ListItemText
            primary={site.name}
            secondary={site.address ?? countLabel(site._count?.buildings ?? 0, 'Gebäude', 'Gebäude')}
            slotProps={{
              primary: { sx: { fontWeight: 600 } },
            }}
          />
        </ListItemButton>
      </TreeRow>
      <Collapse in={open} unmountOnExit>
        <List dense disablePadding>
          {isLoading && <TreeSkeleton pl={4} />}
          {isError && (
            <Alert severity="error" sx={{ ml: 4, mr: 2, my: 0.5 }}>
              {errorMessage(error)}
            </Alert>
          )}
          {data && (data.buildings?.length ?? 0) === 0 && (
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
                pl: 4,
                py: 0.75,
              }}
            >
              Noch keine Gebäude.
            </Typography>
          )}
          {data?.buildings?.map((b) => (
            <BuildingRow key={b.id} building={b} />
          ))}
        </List>
      </Collapse>
    </Ctx.Provider>
  );
}

/** Zeilen eines mehrzeiligen Textfelds in Namen umwandeln (leere Zeilen und Duplikate entfernt). */
function parseNames(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const name = line.trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out;
}

export function Sites() {
  const [params] = useSearchParams();
  const { canWrite, canDelete } = useRole();
  const isSiteAdmin = useAuth(s => s.user?.role === 'SITE_ADMIN');
  const qc = useQueryClient();
  const q = useSites();
  const data = q.data;

  // Klappzustand des Baums (Schlüssel `kind:id`) – nach dem Anlegen wird der Elternknoten geöffnet.
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    const keys = ['site', 'building', 'floor'].flatMap(kind => { const id = Number(params.get(kind)); return Number.isSafeInteger(id) && id > 0 ? [nodeKey(kind as Kind, id)] : []; });
    if (keys.length) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Suchtreffer ?ffnet die Standortkette
      setExpanded(prev => new Set([...prev, ...keys]));
    }
  }, [params]);
  const isOpen = useCallback((key: string) => expanded.has(key), [expanded]);
  const toggle = useCallback(
    (key: string) =>
      setExpanded((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      }),
    [],
  );
  const expand = useCallback(
    (key: string) => setExpanded((prev) => (prev.has(key) ? prev : new Set(prev).add(key))),
    [],
  );

  // Alle Standort-bezogenen Queries neu laden (Baum kann beliebig tief offen sein).
  const treeKeys = useMemo(
    () => [
      queryKeys.sites.all,
      queryKeys.sites.details,
      queryKeys.buildings.details,
      queryKeys.floors.details,
      queryKeys.rooms.all,
      queryKeys.floors.all,
    ],
    [],
  );
  const invalidateTree = () => Promise.all(treeKeys.map((k) => qc.invalidateQueries({ queryKey: k })));

  const crud = useCrudDialog<TreeEntity, FormFields>({
    endpoint: ({ entity, form }) => ENDPOINT[(form?.kind ?? entity?.kind ?? 'site') as Kind],
    invalidate: treeKeys,
    empty: EMPTY,
    toForm: (e) => ({
      kind: e.kind,
      name: e.name,
      address: e.address ?? '',
      level: e.level != null ? String(e.level) : '',
      description: e.description ?? '',
    }),
    toPayload: (f, { editing }) => {
      const payload: Record<string, unknown> = { name: f.name };
      if (f.kind === 'site') payload.address = f.address; // '' → null (Hook)
      if (f.kind === 'room') payload.description = f.description; // '' → null (Hook)
      if (f.kind === 'floor') payload.level = f.level.trim() === '' ? null : Number(f.level);
      if (!editing) {
        const pk = PARENT_KEY[f.kind];
        if (pk && f.parentId != null) payload[pk] = f.parentId;
      }
      return payload;
    },
    validate: (f) => {
      if (!f.name.trim()) return 'Name ist erforderlich.';
      if (f.kind === 'floor' && f.level.trim() !== '' && !Number.isInteger(Number(f.level)))
        return 'Etagen-Ebene muss eine ganze Zahl sein.';
      return null;
    },
    onSaved: (_result, { mode, form }) => {
      toast.success(`${LABEL[form.kind]} ${mode === 'create' ? 'angelegt' : 'gespeichert'}.`);
      // Nach dem Anlegen den Elternzweig aufklappen, damit das neue Objekt sichtbar ist.
      if (mode === 'create' && form.parentId != null) {
        const parentKind: Record<Kind, Kind | null> = {
          site: null,
          building: 'site',
          floor: 'building',
          room: 'floor',
        };
        const pk = parentKind[form.kind];
        if (pk) expand(nodeKey(pk, form.parentId));
      }
    },
    onDeleted: (e) => toast.success(`${LABEL[e.kind]} gelöscht.`),
  });
  const { form, patch } = crud;

  // Mehrfach-Anlage (Etagen/Räume): ein Name je Zeile.
  const [bulk, setBulk] = useState<BulkState | null>(null);
  const [bulkText, setBulkText] = useState('');
  const [bulkStartLevel, setBulkStartLevel] = useState('');
  const [bulkError, setBulkError] = useState<string>();
  const bulkNames = useMemo(() => parseNames(bulkText), [bulkText]);
  const bulkMutation = useMutation({
    mutationFn: async () => {
      if (!bulk) return [];
      if (bulk.kind === 'floor') {
        const start = bulkStartLevel.trim() === '' ? null : Number(bulkStartLevel);
        const levels = start == null ? undefined : bulkNames.map((_, i) => start + i);
        return (await api.post<Floor[]>('/floors/bulk', { buildingId: bulk.parentId, names: bulkNames, levels })).data;
      }
      return (await api.post<Room[]>('/rooms/bulk', { floorId: bulk.parentId, names: bulkNames })).data;
    },
    onSuccess: async (created) => {
      await invalidateTree();
      if (bulk) expand(nodeKey(bulk.kind === 'floor' ? 'building' : 'floor', bulk.parentId));
      const n = Array.isArray(created) ? created.length : bulkNames.length;
      toast.success(
        bulk?.kind === 'floor'
          ? `${countLabel(n, 'Etage', 'Etagen')} angelegt.`
          : `${countLabel(n, 'Raum', 'Räume')} angelegt.`,
      );
      setBulk(null);
    },
    onError: (e) => setBulkError(errorMessage(e)),
  });
  const submitBulk = async () => {
    setBulkError(undefined);
    if (bulkNames.length === 0) {
      setBulkError('Bitte mindestens einen Namen eingeben (ein Name je Zeile).');
      return;
    }
    if (bulk?.kind === 'floor' && bulkStartLevel.trim() !== '' && !Number.isInteger(Number(bulkStartLevel))) {
      setBulkError('Die Ebene der ersten Zeile muss eine ganze Zahl sein.');
      return;
    }
    try {
      await bulkMutation.mutateAsync();
    } catch {
      /* Meldung steht in bulkError */
    }
  };

  const ctx: SitesCtx = {
    canWrite,
    canDelete,
    isOpen,
    toggle,
    openCreate: (kind, parentId) => crud.open({ kind, parentId }),
    openBulk: (state) => {
      setBulk(state);
      setBulkText('');
      setBulkStartLevel('');
      setBulkError(undefined);
    },
    openEdit: (entity) => crud.openEdit(entity),
    confirmDelete: (entity) => crud.askRemove(entity),
  };

  // Standort-Reihenfolge ändern: betroffenen Standort mit dem Nachbarn tauschen
  // und die komplette ID-Reihenfolge ans Backend schicken.
  const reorderMutation = useMutation({
    mutationFn: async (ids: number[]) => {
      await api.patch('/sites/reorder', { ids });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.sites.all }),
    onError: (e) => toast.error(errorMessage(e)),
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

  const dialogTitle = `${LABEL[form.kind]} ${crud.isEdit ? 'bearbeiten' : 'anlegen'}`;

  return (
    <Ctx.Provider value={ctx}>
      <Box>
        <PageHeader
          title="Standorte"
          subtitle="Standort › Gebäude › Etage › Raum – Räume sind der Ort für Racks, Datendosen und Geräte."
          actionItems={
            canWrite && !isSiteAdmin
              ? [
                  {
                    key: 'create',
                    label: 'Neuer Standort',
                    icon: <AddIcon />,
                    primary: true,
                    onClick: () => crud.open({ kind: 'site' }),
                  },
                ]
              : []
          }
        />
        <Card>
          <CardContent>
            <QueryState query={q}>
              {(sites) =>
                sites.length === 0 ? (
                  <EmptyState
                    icon={<PlaceIcon fontSize="inherit" />}
                    title="Noch keine Standorte"
                    description="Beginnen Sie mit einem Standort (z. B. Rathaus); darunter legen Sie Gebäude, Etagen und Räume an."
                    action={
                      canWrite && (
                        <Button variant="contained" startIcon={<AddIcon />} onClick={() => crud.open({ kind: 'site' })}>
                          Neuer Standort
                        </Button>
                      )
                    }
                  />
                ) : (
                  <List aria-label="Standortbaum">
                    {sites.map((s, i) => (
                      <SiteRow
                        key={s.id}
                        site={s}
                        isFirst={i === 0}
                        isLast={i === sites.length - 1}
                        onMove={moveSite}
                      />
                    ))}
                  </List>
                )
              }
            </QueryState>
          </CardContent>
        </Card>

        <FormDialog {...crud.dialogProps} title={dialogTitle}>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField
              label="Name"
              value={form.name}
              onChange={(e) => patch({ name: e.target.value })}
              required
              fullWidth
              // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins erste Feld des gerade geöffneten Dialogs
              autoFocus
            />
            {form.kind === 'site' && (
              <TextField
                label="Adresse"
                value={form.address}
                onChange={(e) => patch({ address: e.target.value })}
                fullWidth
              />
            )}
            {form.kind === 'floor' && (
              <TextField
                label="Ebene (Zahl)"
                type="number"
                value={form.level}
                helperText="0 = Erdgeschoss, 1 = 1. OG, -1 = Untergeschoss (steuert die Sortierung)"
                onChange={(e) => patch({ level: e.target.value })}
                fullWidth
              />
            )}
            {form.kind === 'room' && (
              <TextField
                label="Beschreibung"
                value={form.description}
                onChange={(e) => patch({ description: e.target.value })}
                multiline
                minRows={2}
                fullWidth
              />
            )}
          </Stack>
        </FormDialog>

        <FormDialog
          open={bulk !== null}
          title={
            bulk?.kind === 'floor' ? `Etagen anlegen – ${bulk.parentName}` : `Räume anlegen – ${bulk?.parentName ?? ''}`
          }
          onSubmit={submitBulk}
          onCancel={() => setBulk(null)}
          loading={bulkMutation.isPending}
          error={bulkError}
          submitLabel={bulkNames.length > 0 ? `${bulkNames.length} anlegen` : 'Anlegen'}
        >
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField
              label={bulk?.kind === 'floor' ? 'Etagen (ein Name je Zeile)' : 'Räume (ein Name je Zeile)'}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              multiline
              minRows={6}
              fullWidth
              // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins erste Feld des gerade geöffneten Dialogs
              autoFocus
              placeholder={bulk?.kind === 'floor' ? 'EG\n1. OG\n2. OG\n3. OG' : '101\n102\n103'}
              helperText={`${bulkNames.length} ${bulk?.kind === 'floor' ? 'Etagen' : 'Räume'} erkannt – Leerzeilen und Duplikate werden übersprungen.`}
            />
            {bulk?.kind === 'floor' && (
              <TextField
                label="Ebene der ersten Zeile (optional)"
                type="number"
                value={bulkStartLevel}
                onChange={(e) => setBulkStartLevel(e.target.value)}
                helperText="Jede weitere Zeile erhält die nächsthöhere Ebene (z. B. 0 → EG, 1. OG = 1, 2. OG = 2). Leer = keine Ebenen."
                sx={{ maxWidth: 320 }}
              />
            )}
          </Stack>
        </FormDialog>

        <ConfirmDialog
          {...crud.confirmProps}
          title={crud.toDelete ? `${LABEL[crud.toDelete.kind]} löschen` : ''}
          confirmLabel="Löschen"
          message={
            crud.toDelete
              ? `${LABEL[crud.toDelete.kind]} „${crud.toDelete.name}" wirklich löschen? ${deleteImpact(crud.toDelete.kind, crud.toDelete._count)}`
              : ''
          }
        />
      </Box>
    </Ctx.Provider>
  );
}
