import { useNavigate, useParams } from 'react-router-dom';
import { Box, Chip, Stack, TableBody, TableCell, TableHead, TableRow } from '@mui/material';
import LanIcon from '@mui/icons-material/Lan';
import SettingsEthernetIcon from '@mui/icons-material/SettingsEthernet';
import DevicesIcon from '@mui/icons-material/Devices';
import { queryKeys, useDetail } from '../api/queries';
import { ScrollTable } from '../components/ScrollTable';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { SectionCard } from '../components/SectionCard';
import { EntityLink } from '../components/EntityLink';
import { StatusChip } from '../components/StatusChip';
import { portPath } from '../lib/chain';
import { labelDeviceType, labelPortStatus } from '../lib/labels';
import { useRecentlyOpened } from '../lib/useRecentlyOpened';
import { portStatusColor } from '../theme';
import type { VlanDetail as VlanDetailData } from '../types';

export function VlanDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const q = useDetail<VlanDetailData>(queryKeys.vlans.detail(id), `/vlans/${id}`);
  const vlan = q.data;

  useRecentlyOpened(vlan && { path: `/vlans/${vlan.id}`, label: `VLAN ${vlan.vlanId} ${vlan.name}`, type: 'VLAN' });

  return (
    <QueryState query={q} backTo="/vlans" backLabel="Zurück zu den VLANs">
      {(v) => {
        // Endgeräte, die an einem Access-Port dieses VLANs hängen.
        const devices = v.ports
          .map((p) => (p.device ? { ...p.device, portId: p.id, portName: p.name, switch: p.switch } : null))
          .filter((d): d is NonNullable<typeof d> => d != null);
        return (
          <Box>
            <PageHeader
              breadcrumbs={[{ label: 'VLANs', to: '/vlans' }, { label: `${v.vlanId} · ${v.name}` }]}
              icon={<Box sx={{ width: 18, height: 18, borderRadius: '50%', bgcolor: v.color }} />}
              title={v.name}
              meta={<Chip size="small" label={`VLAN ${v.vlanId}`} />}
              subtitle={v.description ?? undefined}
            />

            <Stack direction="row" spacing={1} sx={{ mb: 2, flexWrap: 'wrap' }} useFlexGap>
              <Chip variant="outlined" label={`${v.ports.length} Access-Ports`} />
              <Chip variant="outlined" label={`${v.taggedPorts.length} getaggte Ports`} />
              <Chip variant="outlined" label={`${v.subnets.length} Subnetze`} />
              <Chip variant="outlined" label={`${devices.length} Endgeräte`} />
            </Stack>

            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
              <SectionCard
                icon={<SettingsEthernetIcon color="primary" />}
                title="Access-Ports (untagged)"
                count={v.ports.length}
              >
                <ScrollTable size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Switch</TableCell>
                      <TableCell>Port</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Gerät</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {v.ports.map((p) => (
                      <TableRow
                        key={p.id}
                        hover
                        sx={{ cursor: p.switch ? 'pointer' : undefined }}
                        onClick={() => p.switch && navigate(portPath(p.switch.id, p.id))}
                      >
                        <TableCell>
                          {p.switch ? (
                            <EntityLink to={`/switches/${p.switch.id}`}>{p.switch.hostname}</EntityLink>
                          ) : (
                            '–'
                          )}
                        </TableCell>
                        <TableCell>
                          {p.switch ? (
                            <EntityLink to={portPath(p.switch.id, p.id)} fontWeight={600}>
                              {p.name}
                            </EntityLink>
                          ) : (
                            p.name
                          )}
                        </TableCell>
                        <TableCell>
                          <StatusChip label={labelPortStatus(p.status)} color={portStatusColor[p.status]} />
                        </TableCell>
                        <TableCell>
                          {p.device ? <EntityLink to={`/devices/${p.device.id}`}>{p.device.name}</EntityLink> : '–'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </ScrollTable>
              </SectionCard>

              <SectionCard icon={<LanIcon color="secondary" />} title="Getaggte Ports" count={v.taggedPorts.length}>
                <ScrollTable size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Switch</TableCell>
                      <TableCell>Port</TableCell>
                      <TableCell>Status</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {v.taggedPorts.map(({ port }) => (
                      <TableRow
                        key={port.id}
                        hover
                        sx={{ cursor: port.switch ? 'pointer' : undefined }}
                        onClick={() => port.switch && navigate(portPath(port.switch.id, port.id))}
                      >
                        <TableCell>
                          {port.switch ? (
                            <EntityLink to={`/switches/${port.switch.id}`}>{port.switch.hostname}</EntityLink>
                          ) : (
                            '–'
                          )}
                        </TableCell>
                        <TableCell>
                          {port.switch ? (
                            <EntityLink to={portPath(port.switch.id, port.id)} fontWeight={600}>
                              {port.name}
                            </EntityLink>
                          ) : (
                            port.name
                          )}
                        </TableCell>
                        <TableCell>
                          <StatusChip label={labelPortStatus(port.status)} color={portStatusColor[port.status]} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </ScrollTable>
              </SectionCard>

              <SectionCard icon={<SettingsEthernetIcon color="action" />} title="Subnetze" count={v.subnets.length}>
                <ScrollTable size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>CIDR</TableCell>
                      <TableCell>Name</TableCell>
                      <TableCell>Gateway</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {v.subnets.map((s) => (
                      <TableRow key={s.id} hover sx={{ cursor: 'pointer' }} onClick={() => navigate('/ipam')}>
                        <TableCell>
                          <EntityLink to="/ipam" fontWeight={600}>
                            {s.cidr}
                          </EntityLink>
                        </TableCell>
                        <TableCell>{s.name}</TableCell>
                        <TableCell>{s.gateway ?? '–'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </ScrollTable>
              </SectionCard>

              <SectionCard icon={<DevicesIcon color="action" />} title="Endgeräte" count={devices.length}>
                <ScrollTable size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Gerät</TableCell>
                      <TableCell>Typ</TableCell>
                      <TableCell>IP-Adresse</TableCell>
                      <TableCell>Port</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {devices.map((d) => (
                      <TableRow
                        key={d.id}
                        hover
                        sx={{ cursor: 'pointer' }}
                        onClick={() => navigate(`/devices/${d.id}`)}
                      >
                        <TableCell>
                          <EntityLink to={`/devices/${d.id}`} fontWeight={600}>
                            {d.name}
                          </EntityLink>
                        </TableCell>
                        <TableCell>{labelDeviceType(d.type)}</TableCell>
                        <TableCell>{d.ipAddress ?? '–'}</TableCell>
                        <TableCell>
                          {d.switch ? (
                            <EntityLink to={portPath(d.switch.id, d.portId)}>
                              {d.switch.hostname} · {d.portName}
                            </EntityLink>
                          ) : (
                            d.portName
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </ScrollTable>
              </SectionCard>
            </Box>
          </Box>
        );
      }}
    </QueryState>
  );
}
