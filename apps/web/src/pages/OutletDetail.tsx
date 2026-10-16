import { useMemo, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Grid,
  List,
  ListItem,
  ListItemText,
  Stack,
  Typography,
} from '@mui/material';
import ReportProblemIcon from '@mui/icons-material/ReportProblem';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import LinkIcon from '@mui/icons-material/Link';
import EditIcon from '@mui/icons-material/Edit';
import AddIcon from '@mui/icons-material/Add';
import DevicesIcon from '@mui/icons-material/Devices';
import SettingsInputHdmiIcon from '@mui/icons-material/SettingsInputHdmi';
import { api } from '../api/client';
import { queryKeys, useDetail, usePatchPanels, useRooms } from '../api/queries';
import { useRole } from '../lib/useRole';
import { useCrudDialog } from '../lib/useCrudDialog';
import { useRecentlyOpened } from '../lib/useRecentlyOpened';
import { chainFromOutlet, panelPortPath } from '../lib/chain';
import { errorMessage } from '../lib/format';
import { labelDeviceStatus, labelDeviceType, patchPanelMediumLabel } from '../lib/labels';
import { deviceStatusColor } from '../theme';
import { toast } from '../lib/toast';
import { ConnectionChain } from '../components/ConnectionChain';
import { ConnectionStatusChip } from '../components/ConnectionStatus';
import { EntitySelect } from '../components/EntitySelect';
import { EntityLink } from '../components/EntityLink';
import { OutletOccupancy } from '../components/outlet/OutletOccupancy';
import { HistoryPanel } from '../components/HistoryPanel';
import { PageHeader } from '../components/PageHeader';
import { roomCrumbs } from '../components/Breadcrumbs';
import { QueryState } from '../components/QueryState';
import { EmptyState } from '../components/EmptyState';
import { StatusChip } from '../components/StatusChip';
import { KeyValueRow } from '../components/KeyValueRow';
import { FormDialog } from '../components/FormDialog';
import { RoomPlanCard } from '../components/plans/RoomPlanCard';
import {
  EMPTY_OUTLET_FORM,
  OutletFormFields,
  outletToForm,
  outletToPayload,
  validateOutletForm,
  type OutletForm,
} from '../components/outlet/OutletFormFields';
import type { Outlet, PatchPanel } from '../types';

export function OutletDetail() {
  const { id } = useParams();
  const q = useDetail<Outlet>(queryKeys.outlets.detail(id), `/outlets/${id}`);
  return (
    <QueryState
      query={q}
      backTo="/outlets"
      backLabel="Zurück zu den Datendosen"
      notFoundTitle="Datendose nicht gefunden"
    >
      {(outlet) => <OutletView outlet={outlet} />}
    </QueryState>
  );
}

function OutletView({ outlet }: { outlet: Outlet }) {
  const { canWrite } = useRole();
  const [error, setError] = useState<string>();
  const { data: rooms } = useRooms({ enabled: canWrite });

  useRecentlyOpened({
    path: `/outlets/${outlet.id}`,
    label: outlet.label,
    type: 'Datendose',
    sub: outlet.room?.name,
  });

  const steps = useMemo(() => chainFromOutlet(outlet), [outlet]);
  const devices = outlet.devices ?? [];

  const crud = useCrudDialog<Outlet, OutletForm>({
    endpoint: '/outlets',
    invalidate: [
      queryKeys.outlets.detail(outlet.id),
      queryKeys.outlets.all,
      queryKeys.rooms.details,
      queryKeys.devices.all,
    ],
    empty: EMPTY_OUTLET_FORM,
    toForm: outletToForm,
    toPayload: (f, { editing }) => outletToPayload(f, editing),
    validate: validateOutletForm,
    entityLabel: 'Datendose',
  });

  return (
    <Box>
      <PageHeader
        breadcrumbs={[...roomCrumbs(outlet.room), { label: outlet.label }]}
        icon={<SettingsInputHdmiIcon />}
        title={`Datendose ${outlet.label}`}
        meta={<Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
          {outlet.defective && <Chip color="error" size="small" icon={<ReportProblemIcon />} label="Defekt" />}
          <OutletOccupancy outlet={outlet} onlyShared />
          {outlet.connectionStatus && <ConnectionStatusChip status={outlet.connectionStatus} />}
        </Stack>}
        subtitle={
          outlet.room ? (
            <>
              Raum <EntityLink to={`/rooms/${outlet.room.id}`}>{outlet.room.name}</EntityLink>
            </>
          ) : (
            'Keinem Raum zugeordnet'
          )
        }
        actions={
          canWrite && (
            <Button variant="contained" startIcon={<EditIcon />} onClick={() => crud.openEdit(outlet)}>
              Bearbeiten
            </Button>
          )
        }
      />
      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(undefined)}>
          {error}
        </Alert>
      )}
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 5 }}>
          <Stack spacing={2}>
            <Card>
              <CardContent>
                <Typography variant="h6" gutterBottom>
                  Stammdaten
                </Typography>
                <KeyValueRow label="Bezeichnung" value={outlet.label} />
                <KeyValueRow label="Beschreibung" value={outlet.description} />
                <KeyValueRow
                  label="Raum"
                  value={
                    outlet.room ? <EntityLink to={`/rooms/${outlet.room.id}`}>{outlet.room.name}</EntityLink> : null
                  }
                />
                <KeyValueRow label="Etage" value={outlet.room?.floor?.name} />
                <KeyValueRow
                  label="Standort"
                  value={[outlet.room?.floor?.building?.site?.name, outlet.room?.floor?.building?.name]
                    .filter(Boolean)
                    .join(' / ')}
                />
                <KeyValueRow label="Status" value={outlet.defective ? 'Defekt' : 'Funktionsfähig'} />
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <Typography variant="h6" gutterBottom>
                  Endgeräte ({devices.length})
                </Typography>
                {devices.length === 0 ? (
                  <EmptyState
                    compact
                    icon={<DevicesIcon fontSize="inherit" />}
                    title="Kein Endgerät angeschlossen"
                    action={
                      canWrite && (
                        <Button
                          size="small"
                          startIcon={<AddIcon />}
                          component={RouterLink}
                          to={`/devices?outletId=${outlet.id}${outlet.roomId != null ? '&roomId=' + outlet.roomId : ''}`}
                        >
                          Gerät anlegen
                        </Button>
                      )
                    }
                  />
                ) : (
                  <List dense disablePadding>
                    {devices.map((d) => (
                      <ListItem
                        key={d.id}
                        disableGutters
                        secondaryAction={
                          <StatusChip label={labelDeviceStatus(d.status)} color={deviceStatusColor[d.status]} />
                        }
                      >
                        <ListItemText
                          primary={
                            <EntityLink to={`/devices/${d.id}`} fontWeight={600}>
                              {d.name}
                            </EntityLink>
                          }
                          secondary={
                            [labelDeviceType(d), d.ipAddress, d.macAddress].filter(Boolean).join(' · ') ||
                            undefined
                          }
                        />
                      </ListItem>
                    ))}
                  </List>
                )}
              </CardContent>
            </Card>
            {canWrite && <PatchAssignmentCard outlet={outlet} onError={setError} />}
            {outlet.roomId != null && <RoomPlanCard key={outlet.roomId} roomId={outlet.roomId} />}
            <Card>
              <CardContent>
                <Typography variant="h6" gutterBottom>
                  Verlauf
                </Typography>
                <HistoryPanel objectType="Outlets" objectId={outlet.id} />
              </CardContent>
            </Card>
          </Stack>
        </Grid>
        <Grid size={{ xs: 12, md: 7 }}>
          <Typography variant="h6" sx={{ mb: 1 }}>
            Verbindungskette
          </Typography>
          <ConnectionChain steps={steps} />
          {!outlet.patchPanelPort && (
            <Alert severity="info" sx={{ mt: 2, maxWidth: 460 }}>
              Die Datendose ist mit keinem Patchfeld-Port verbunden
              {canWrite ? ' – unten unter „Patchfeld-Zuordnung" verbinden.' : '.'}
            </Alert>
          )}
        </Grid>
      </Grid>

      {canWrite && (
        <FormDialog {...crud.dialogProps} title="Datendose bearbeiten">
          <OutletFormFields form={crud.form} patch={crud.patch} isEdit rooms={rooms ?? []} allowCreateRoom={canWrite} />
        </FormDialog>
      )}
    </Box>
  );
}

/** Datendose mit einem Patchfeld-Port verbinden/trennen (standortgefiltert). */
function PatchAssignmentCard({ outlet, onError }: { outlet: Outlet; onError: (m?: string) => void }) {
  const qc = useQueryClient();
  const [panelId, setPanelId] = useState<number | ''>('');
  const [portId, setPortId] = useState<number | ''>('');

  const { data: panels } = usePatchPanels();
  const { data: panel } = useQuery({
    queryKey: queryKeys.patchpanels.detail(panelId),
    queryFn: async () => (await api.get<PatchPanel>(`/patchpanels/${panelId}`)).data,
    enabled: panelId !== '',
  });

  // Nur Patchfelder am Standort der Datendose anbieten (sofern bekannt).
  const siteId = outlet.room?.floor?.building?.site?.id;
  const panelOptions = useMemo(
    () =>
      (panels ?? [])
        .filter((p) => siteId == null || p.rack?.room?.floor?.building?.site?.id === siteId)
        .map((p) => ({
          id: p.id,
          label: p.name,
          sub: [patchPanelMediumLabel[p.medium ?? 'COPPER'], p.rack?.name].filter(Boolean).join(' · '),
        })),
    [panels, siteId],
  );

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.outlets.detail(outlet.id) });
    void qc.invalidateQueries({ queryKey: queryKeys.outlets.all });
    void qc.invalidateQueries({ queryKey: queryKeys.patchpanels.all });
    void qc.invalidateQueries({ queryKey: queryKeys.patchpanels.details });
  };

  const connect = useMutation({
    mutationFn: async (targetPortId: number) =>
      (await api.patch(`/patchpanels/ports/${targetPortId}/link`, { outletId: outlet.id })).data,
    onSuccess: () => {
      setPanelId('');
      setPortId('');
      onError(undefined);
      toast.success('Datendose verbunden.');
      refresh();
    },
    onError: (e) => onError(errorMessage(e)),
  });
  const disconnect = useMutation({
    mutationFn: async (currentPortId: number) =>
      (await api.patch(`/patchpanels/ports/${currentPortId}/link`, { outletId: null })).data,
    onSuccess: () => {
      onError(undefined);
      toast.success('Datendose getrennt.');
      refresh();
    },
    onError: (e) => onError(errorMessage(e)),
  });

  const current = outlet.patchPanelPort;

  return (
    <Card>
      <CardContent>
        <Typography variant="h6" gutterBottom>
          Patchfeld-Zuordnung
        </Typography>
        {current ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="body2" sx={{ flex: 1 }}>
              <EntityLink to={panelPortPath(current.patchPanel?.id ?? current.patchPanelId, current.number)}>
                {current.patchPanel?.name ?? 'Patchfeld'}
              </EntityLink>{' '}
              · Port {current.number}
            </Typography>
            <Button
              size="small"
              color="error"
              startIcon={<LinkOffIcon />}
              disabled={disconnect.isPending}
              onClick={() => disconnect.mutate(current.id)}
            >
              Trennen
            </Button>
          </Box>
        ) : (
          <Stack spacing={1.5}>
            <EntitySelect
              label="Patchfeld"
              value={panelId}
              placeholder="Patchfeld suchen …"
              onChange={(pid) => {
                setPanelId(pid);
                setPortId('');
              }}
              options={panelOptions}
            />
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Box sx={{ flex: 1 }}>
                <EntitySelect
                  label="Port"
                  disabled={panelId === ''}
                  value={portId}
                  onChange={setPortId}
                  options={(panel?.ports ?? []).map((pt) => {
                    const busy = pt.outlet
                      ? `Datendose ${pt.outlet.label}`
                      : pt.linkedPanelPort
                        ? 'Strecke'
                        : undefined;
                    return { id: pt.id, label: `Port ${pt.number}`, sub: busy, disabled: !!busy };
                  })}
                />
              </Box>
              <Button
                size="small"
                variant="contained"
                startIcon={<LinkIcon />}
                disabled={connect.isPending || portId === ''}
                onClick={() => connect.mutate(Number(portId))}
              >
                Verbinden
              </Button>
            </Box>
            {siteId != null && panelOptions.length === 0 && (
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                }}
              >
                Keine Patchfelder an diesem Standort.
              </Typography>
            )}
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}
