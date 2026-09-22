import { Link as RouterLink, useParams } from 'react-router-dom';
import { Box, Button, ListItemButton, ListItemText } from '@mui/material';
import PrintIcon from '@mui/icons-material/Print';
import AddIcon from '@mui/icons-material/Add';
import DnsIcon from '@mui/icons-material/Dns';
import RouterIcon from '@mui/icons-material/Router';
import SettingsInputComponentIcon from '@mui/icons-material/SettingsInputComponent';
import SettingsInputHdmiIcon from '@mui/icons-material/SettingsInputHdmi';
import DevicesIcon from '@mui/icons-material/Devices';
import MeetingRoomIcon from '@mui/icons-material/MeetingRoom';
import { queryKeys, useDetail } from '../api/queries';
import { useRole } from '../lib/useRole';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { SectionCard } from '../components/SectionCard';
import { labelDeviceType } from '../lib/labels';
import { useRecentlyOpened } from '../lib/useRecentlyOpened';
import type { Room } from '../types';

export function RoomDetail() {
  const { id } = useParams();
  const { canWrite } = useRole();
  const q = useDetail<Room>(queryKeys.rooms.detail(id), `/rooms/${id}`);
  const room = q.data;

  const chain = room
    ? [room.floor?.building?.site?.name, room.floor?.building?.name, room.floor?.name].filter(Boolean).join(' / ')
    : '';
  useRecentlyOpened(room && { path: `/rooms/${room.id}`, label: room.name, type: 'Raum', sub: chain || undefined });

  return (
    <QueryState query={q} backTo="/sites" backLabel="Zurück zu den Standorten" notFoundTitle="Raum nicht gefunden">
      {(r) => {
        const racks = r.racks ?? [];
        const switches = racks.flatMap((rk) => (rk.switches ?? []).map((s) => ({ ...s, rackName: rk.name })));
        const panels = racks.flatMap((rk) => (rk.patchPanels ?? []).map((p) => ({ ...p, rackName: rk.name })));
        const outlets = r.outlets ?? [];
        const devices = r.devices ?? [];
        return (
          <Box>
            <PageHeader
              breadcrumbs={[{ label: 'Standorte', to: '/sites' }, { label: r.name }]}
              icon={<MeetingRoomIcon />}
              title={r.name}
              subtitle={[chain, r.description].filter(Boolean).join(' · ') || undefined}
              actions={
                <>
                  <Button size="small" startIcon={<PrintIcon />} onClick={() => window.print()}>
                    Drucken
                  </Button>
                  {canWrite && (
                    <>
                      {/* Zielseiten lesen ?roomId= und öffnen den Anlege-Dialog mit vorbelegtem Raum. */}
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<AddIcon />}
                        component={RouterLink}
                        to={`/outlets?roomId=${r.id}`}
                      >
                        Datendose anlegen
                      </Button>
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<AddIcon />}
                        component={RouterLink}
                        to={`/devices?roomId=${r.id}`}
                      >
                        Gerät anlegen
                      </Button>
                      <Button
                        size="small"
                        variant="contained"
                        startIcon={<AddIcon />}
                        component={RouterLink}
                        to={`/racks?roomId=${r.id}`}
                      >
                        Rack anlegen
                      </Button>
                    </>
                  )}
                </>
              }
            />

            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
              <SectionCard
                list
                icon={<DnsIcon color="action" />}
                title="Racks"
                count={racks.length}
                emptyText="Kein Rack in diesem Raum."
              >
                {racks.map((rk) => (
                  <ListItemButton key={rk.id} component={RouterLink} to={`/racks/${rk.id}`}>
                    <ListItemText primary={rk.name} secondary={`${rk.heightUnits} HE`} />
                  </ListItemButton>
                ))}
              </SectionCard>

              <SectionCard
                list
                icon={<RouterIcon color="primary" />}
                title="Netzwerkknoten"
                count={switches.length}
                emptyText="Kein Netzwerkknoten in den Racks dieses Raums."
              >
                {switches.map((s) => (
                  <ListItemButton key={s.id} component={RouterLink} to={`/switches/${s.id}`}>
                    <ListItemText
                      primary={s.hostname}
                      secondary={[[s.vendor, s.model].filter(Boolean).join(' '), s.rackName]
                        .filter(Boolean)
                        .join(' · ')}
                    />
                  </ListItemButton>
                ))}
              </SectionCard>

              <SectionCard
                list
                icon={<SettingsInputComponentIcon color="action" />}
                title="Patchfelder"
                count={panels.length}
                emptyText="Kein Patchfeld in den Racks dieses Raums."
              >
                {panels.map((p) => (
                  <ListItemButton key={p.id} component={RouterLink} to={`/patchpanels/${p.id}`}>
                    <ListItemText
                      primary={p.name}
                      secondary={[`${p.portCount} Ports`, p.rackName].filter(Boolean).join(' · ')}
                    />
                  </ListItemButton>
                ))}
              </SectionCard>

              <SectionCard
                list
                icon={<SettingsInputHdmiIcon color="action" />}
                title="Datendosen"
                count={outlets.length}
                emptyText="Keine Datendose in diesem Raum."
              >
                {outlets.map((o) => (
                  <ListItemButton key={o.id} component={RouterLink} to={`/outlets/${o.id}`}>
                    <ListItemText
                      primary={o.label}
                      secondary={o.defective ? 'defekt' : undefined}
                      slotProps={{
                        primary: o.defective
                          ? { sx: { textDecoration: 'line-through', color: 'text.disabled' } }
                          : undefined,
                      }}
                    />
                  </ListItemButton>
                ))}
              </SectionCard>

              <SectionCard
                list
                icon={<DevicesIcon color="action" />}
                title="Endgeräte"
                count={devices.length}
                emptyText="Kein Endgerät in diesem Raum."
              >
                {devices.map((d) => (
                  <ListItemButton key={d.id} component={RouterLink} to={`/devices/${d.id}`}>
                    <ListItemText
                      primary={d.name}
                      secondary={[labelDeviceType(d.type), d.ipAddress].filter(Boolean).join(' · ')}
                    />
                  </ListItemButton>
                ))}
              </SectionCard>
            </Box>
          </Box>
        );
      }}
    </QueryState>
  );
}
