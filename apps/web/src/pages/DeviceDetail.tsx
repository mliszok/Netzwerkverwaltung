import { useState } from 'react';
import { EquipmentLink } from '../components/equipment/EquipmentLink';
import { useParams } from 'react-router-dom';
import { Box, Button, Card, CardContent, Chip, Grid, Stack, Typography } from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import DevicesIcon from '@mui/icons-material/Devices';
import { queryKeys, useDetail } from '../api/queries';
import { useRole } from '../lib/useRole';
import { formatDate } from '../lib/format';
import { chainFromDevice } from '../lib/chain';
import { useRecentlyOpened } from '../lib/useRecentlyOpened';
import { deviceStatusLabel, labelDeviceType } from '../lib/labels';
import { deviceStatusColor } from '../theme';
import { DeviceConnection } from '../components/ConnectionStatus';
import { roomCrumbs } from '../components/Breadcrumbs';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { ConnectionChain } from '../components/ConnectionChain';
import { HistoryPanel } from '../components/HistoryPanel';
import { EntityLink } from '../components/EntityLink';
import { OutletOccupancy } from '../components/outlet/OutletOccupancy';
import { StatusChip } from '../components/StatusChip';
import { KeyValueRow } from '../components/KeyValueRow';
import { DeviceFormDialog } from '../components/device/DeviceFormDialog';
import { DeviceReplaceDialog } from '../components/device/DeviceReplaceDialog';
import type { Device } from '../types';

export function DeviceDetail() {
  const { id } = useParams();
  const { canWrite } = useRole();
  const q = useDetail<Device>(queryKeys.devices.detail(id), `/devices/${id}`);
  const device = q.data;
  const [editOpen, setEditOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);

  useRecentlyOpened(
    device && {
      path: `/devices/${device.id}`,
      label: device.name,
      type: 'Gerät',
      sub: [labelDeviceType(device), device.room?.name].filter(Boolean).join(' · ') || undefined,
    },
  );

  return (
    <QueryState query={q} backTo="/devices" backLabel="Zurück zu den Geräten" notFoundTitle="Gerät nicht gefunden">
      {(d) => (
        <Box>
          <PageHeader
            title={d.name}
            icon={<DevicesIcon />}
            breadcrumbs={[...roomCrumbs(d.room), { label: d.name }]}
            meta={<StatusChip label={deviceStatusLabel[d.status]} color={deviceStatusColor[d.status]} />}
            subtitle={[labelDeviceType(d), d.ipAddress, d.macAddress].filter(Boolean).join(' · ')}
            actionItems={canWrite ? [{ key: 'move', label: 'Gerät umziehen', onClick: () => setMoveOpen(true) }, { key: 'replace', label: 'Gerät ersetzen', onClick: () => setReplaceOpen(true), disabled: !!d.replacedById }] : []}
            actions={
              canWrite && (
                <Button variant="contained" startIcon={<EditIcon />} onClick={() => setEditOpen(true)}>
                  Bearbeiten
                </Button>
              )
            }
          />
          {replaceOpen && <DeviceReplaceDialog device={d} onClose={() => setReplaceOpen(false)} />}
          <DeviceFormDialog open={moveOpen} device={d} purpose="move" onClose={() => setMoveOpen(false)} />
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, md: 5 }}>
              <Stack spacing={2}>
                <Card>
                  <CardContent>
                    <Typography variant="h6" gutterBottom>
                      Stammdaten
                    </Typography>
                    <KeyValueRow label="Typ" value={labelDeviceType(d)} />
                    {d.equipmentProfile && <KeyValueRow label="Aufstellung" value={String(d.equipmentProfile.values.mountMode ?? 'Freistehend')} />}
                    {d.equipmentProfile?.rackId && <>
                      <KeyValueRow label="Rack" value={<EntityLink to={`/racks/${d.equipmentProfile.rackId}`}>{d.equipmentProfile.rack?.name ?? `Rack #${d.equipmentProfile.rackId}`}</EntityLink>} />
                      <KeyValueRow label="Rackeinbau" value={d.equipmentProfile.rackUnits === 0 ? 'Seitlich / 0U' : `${d.equipmentProfile.rackUnits} HE · ${d.equipmentProfile.rackPosition ? `unterste HE ${d.equipmentProfile.rackPosition}` : 'Position noch offen'}`} />
                    </>}
                    <KeyValueRow
                      label="Betriebsstatus"
                      value={<StatusChip label={deviceStatusLabel[d.status]} color={deviceStatusColor[d.status]} />}
                    />
                    <KeyValueRow label="IP-Adresse" value={d.ipAddress} mono />
                    <KeyValueRow label="MAC-Adresse" value={d.macAddress} mono />
                    <Box sx={{ my: 1.5, minWidth: 0 }}><Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>Anschlussstatus (Dokumentation)</Typography><DeviceConnection device={d} details /></Box>
                    <KeyValueRow
                      label="Raum"
                      value={d.room ? <EntityLink to={`/rooms/${d.room.id}`}>{d.room.name}</EntityLink> : null}
                    />
                    <KeyValueRow
                      label="Anschluss"
                      value={
                        d.port ? (
                          `Switch-Port (direkt): ${d.port.switch?.hostname ?? ''} ${d.port.name}`
                        ) : d.outlet ? (
                          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
                            <EntityLink to={`/outlets/${d.outlet.id}`}>Datendose {d.outlet.label}</EntityLink>
                            <OutletOccupancy outlet={d.outlet} onlyShared compact />
                          </Stack>
                        ) : (
                          'nicht angeschlossen'
                        )
                      }
                    />
                    <KeyValueRow label="Seriennummer" value={d.serialNumber} />
                    <KeyValueRow label="In Betrieb seit" value={formatDate(d.commissionedAt, '')} />
                    <KeyValueRow label="Außer Betrieb am" value={formatDate(d.decommissionedAt, '')} />
                    <KeyValueRow label="Garantie bis" value={formatDate(d.warrantyUntil, '')} />
                  </CardContent>
                </Card>
                {(d.replacedBy || (d.replaces?.length ?? 0) > 0) && (
                  <Card>
                    <CardContent>
                      <Typography variant="h6" gutterBottom>
                        Lebenszyklus
                      </Typography>
                      {d.replacedBy && (
                        <KeyValueRow
                          label="Ersetzt durch"
                          value={<EntityLink to={`/devices/${d.replacedBy.id}`}>{d.replacedBy.name}</EntityLink>}
                        />
                      )}
                      {(d.replaces?.length ?? 0) > 0 && (
                        <Box sx={{ py: 0.5 }}>
                          <Typography
                            variant="body2"
                            sx={{
                              color: 'text.secondary',
                              mb: 0.5,
                            }}
                          >
                            Ersetzt folgende Geräte
                          </Typography>
                          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                            {d.replaces!.map((r) => (
                              <Chip
                                key={r.id}
                                size="small"
                                variant="outlined"
                                clickable
                                label={r.name}
                                component={EntityLink}
                                to={`/devices/${r.id}`}
                              />
                            ))}
                          </Stack>
                        </Box>
                      )}
                    </CardContent>
                  </Card>
                )}
                <Card>
                  <CardContent>
                    <Typography variant="h6" gutterBottom>
                      Verlauf
                    </Typography>
                    <HistoryPanel objectType="Devices" objectId={d.id} />
                    <EquipmentLink kind="device" objectId={d.id} />
                  </CardContent>
                </Card>
              </Stack>
            </Grid>
            <Grid size={{ xs: 12, md: 7 }}>
              <Typography variant="h6" sx={{ mb: 1 }}>
                Verbindungskette
              </Typography>
              <ConnectionChain steps={chainFromDevice(d)} />
              {!d.port && !d.outlet && (
                <Typography
                  variant="body2"
                  sx={{
                    color: 'text.secondary',
                    mt: 1,
                  }}
                >
                  Das Gerät ist weder an einer Datendose noch direkt an einem Switch-Port angeschlossen.
                  {canWrite ? ' Über „Bearbeiten" lässt sich der Anschluss festlegen.' : ''}
                </Typography>
              )}
            </Grid>
          </Grid>

          <DeviceFormDialog open={editOpen} onClose={() => setEditOpen(false)} device={d} />
        </Box>
      )}
    </QueryState>
  );
}
