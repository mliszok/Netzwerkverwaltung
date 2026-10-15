import { Link as RouterLink, useParams, useSearchParams } from 'react-router-dom';
import { RoomEquipment } from '../components/equipment/RoomEquipment';
import { Box, ListItemButton, ListItemText } from '@mui/material';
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
import { DocumentationCard } from '../components/DocumentationCard';
import { RoomWalkthrough } from '../components/RoomWalkthrough';
import { QueryState } from '../components/QueryState';
import { SectionCard } from '../components/SectionCard';
import { OutletOccupancy } from '../components/outlet/OutletOccupancy';
import { labelDeviceType } from '../lib/labels';
import { useRecentlyOpened } from '../lib/useRecentlyOpened';
import type { Room } from '../types';

export function RoomDetail() {
  const { id } = useParams();
  const [params] = useSearchParams();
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
              actionItems={[
                ...(r.floor?.buildingId ? [{ key: 'plan', label: params.has('planId') ? 'Zurück zum Etagenplan' : 'Im Etagenplan anzeigen', to: `/buildings/${r.floor.buildingId}/plans?floorId=${r.floorId}&roomId=${r.id}${Number(params.get('planId')) > 0 ? '&planId=' + Number(params.get('planId')) : ''}` }] : []),
                { key: 'print', label: 'Drucken', icon: <PrintIcon />, onClick: () => window.print() },
                ...(canWrite ? [
                  { key: 'outlet', label: 'Datendose anlegen', icon: <AddIcon />, to: '/outlets?roomId=' + r.id },
                  { key: 'device', label: 'Ger\u00e4t anlegen', icon: <AddIcon />, to: '/devices?roomId=' + r.id },
                  { key: 'rack', label: 'Rack anlegen', icon: <AddIcon />, primary: true, to: '/racks?roomId=' + r.id },
                ] : []),
              ]}
            />

            <DocumentationCard kind="room" id={r.id} />
            <RoomWalkthrough room={r} />

            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, '@media print': { display: 'block', '& > section': { mb: 2 } } }}>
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
                title="Netzwerkgeräte"
                count={switches.length}
                emptyText="Kein Netzwerkgerät in den Racks dieses Raums."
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
                  <Box component="li" key={o.id} sx={{ display: 'flex', alignItems: 'center', gap: 1, pr: 2, flexWrap: 'wrap' }}>
                  <ListItemButton component={RouterLink} to={`/outlets/${o.id}`} sx={{ flex: 1, minWidth: 120 }}>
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
                  <OutletOccupancy outlet={o} onlyShared />
                  </Box>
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
                      secondary={[labelDeviceType(d), d.ipAddress].filter(Boolean).join(' · ')}
                    />
                  </ListItemButton>
                ))}
              </SectionCard>
            </Box>
            <RoomEquipment roomId={r.id} />
          </Box>
        );
      }}
    </QueryState>
  );
}
