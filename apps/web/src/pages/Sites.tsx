import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Box, Card, CardContent, Chip, Collapse, IconButton, LinearProgress, List, ListItemButton,
  ListItemText, Typography,
} from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import ChevronRight from '@mui/icons-material/ChevronRight';
import { api } from '../api/client';
import type { Building, Floor, Room, Site } from '../types';

function RoomRow({ room }: { room: Room }) {
  return (
    <ListItemButton sx={{ pl: 8 }}>
      <ListItemText primary={`🚪 ${room.name}`} secondary={room.description ?? undefined} />
      {room._count && (
        <Box sx={{ display: 'flex', gap: 0.5 }}>
          <Chip size="small" label={`${room._count.racks} Racks`} />
          <Chip size="small" label={`${room._count.outlets} Dosen`} />
          <Chip size="small" label={`${room._count.devices} Geraete`} />
        </Box>
      )}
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
        <ListItemText primary={`🏢 ${floor.name}`} secondary={`${floor._count?.rooms ?? 0} Raeume`} />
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
        <ListItemText primary={`🏬 ${building.name}`} secondary={`${building._count?.floors ?? 0} Etagen`} />
      </ListItemButton>
      <Collapse in={open} unmountOnExit>
        <List dense disablePadding>
          {data?.floors?.map((f) => <FloorRow key={f.id} floor={f} />)}
        </List>
      </Collapse>
    </>
  );
}

function SiteRow({ site }: { site: Site }) {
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
          secondary={site.address ?? `${site._count?.buildings ?? 0} Gebaeude`}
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
  const { data, isLoading } = useQuery({
    queryKey: ['sites'],
    queryFn: async () => (await api.get<Site[]>('/sites')).data,
  });

  return (
    <Box>
      <Typography variant="h5" sx={{ mb: 2 }}>Standorte</Typography>
      <Card>
        <CardContent>
          {isLoading ? (
            <LinearProgress />
          ) : (
            <List>
              {data?.map((s) => <SiteRow key={s.id} site={s} />)}
            </List>
          )}
        </CardContent>
      </Card>
    </Box>
  );
}
