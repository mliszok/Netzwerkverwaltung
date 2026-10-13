import { useState } from 'react';
import { flushSync } from 'react-dom';
import { Link as RouterLink, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import MapIcon from '@mui/icons-material/Map';
import { api } from '../api/client';
import { queryKeys } from '../api/queries';
import { useRole } from '../lib/useRole';
import { requestLeave } from '../lib/unsavedChanges';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { PlanUpload } from '../components/plans/PlanUpload';
import { PlanViewer } from '../components/plans/PlanViewer';
import { planKey, type FloorPlan } from '../components/plans/types';
import type { Building, Floor } from '../types';

export function BuildingPlans() {
  const buildingId = Number(useParams().id),
    [params, setParams] = useSearchParams();
  const { canWrite } = useRole(),
    qc = useQueryClient();
  const [upload, setUpload] = useState(false),
    [editPlan, setEditPlan] = useState<number>();
  const building = useQuery({
    queryKey: queryKeys.buildings.detail(buildingId),
    queryFn: async () => (await api.get<Building>(`/buildings/${buildingId}`)).data,
  });
  const plans = useQuery({
    queryKey: ['floor-plans', 'building', buildingId],
    queryFn: async () => (await api.get<FloorPlan[]>(`/floor-plans?buildingId=${buildingId}`)).data,
  });
  const floorId = Number(params.get('floorId')) || building.data?.floors?.[0]?.id || 0;
  const floorPlans = plans.data?.filter((p) => p.floorId === floorId) ?? [];
  const requested = Number(params.get('planId'));
  const planId = floorPlans.find((p) => p.id === requested)?.id ?? floorPlans[0]?.id ?? 0;
  const floor = useQuery({
    queryKey: queryKeys.floors.detail(floorId),
    queryFn: async () => (await api.get<Floor>(`/floors/${floorId}`)).data,
    enabled: !!floorId,
  });
  const detail = useQuery({
    queryKey: planKey(planId),
    queryFn: async () => (await api.get<FloorPlan>(`/floor-plans/${planId}`)).data,
    enabled: !!planId,
  });
  const choose = (floor: number, plan?: number) =>
    requestLeave(() => {
      setEditPlan(undefined);
      setParams({ floorId: String(floor), ...(plan ? { planId: String(plan) } : {}) });
    });
  return (
    <QueryState query={building} backTo="/sites" backLabel="Zu den Standorten" notFoundTitle="Gebäude nicht gefunden">
      {(b) => (
        <Box>
          <PageHeader
            title="Gebäudepläne"
            icon={<MapIcon />}
            breadcrumbs={[
              { label: 'Standorte', to: '/sites' },
              { label: b.site?.name ?? 'Standort' },
              { label: b.name },
            ]}
            subtitle={`${b.site?.name ?? ''} / ${b.name}`}
            actionItems={
              canWrite
                ? [
                    {
                      key: 'upload',
                      label: 'Plan hochladen',
                      primary: true,
                      disabled: !b.floors?.length,
                      disabledReason: 'Zuerst eine Etage unter Standorte anlegen.',
                      onClick: () => requestLeave(() => setUpload(true)),
                    },
                  ]
                : []
            }
          />
          {!b.floors?.length ? (
            <Alert severity="info">
              Noch keine Etagen vorhanden.{' '}
              <Button component={RouterLink} to={`/sites?buildingId=${b.id}`}>
                Etagen anlegen
              </Button>
            </Alert>
          ) : (
            <QueryState query={plans}>
              {() => (
                <Stack spacing={2}>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                    <TextField
                      select
                      label="Etage"
                      value={floorId}
                      onChange={(e) => choose(Number(e.target.value))}
                      sx={{ flex: 1 }}
                    >
                      {b.floors!.map((f) => (
                        <MenuItem key={f.id} value={f.id}>
                          {f.name}
                        </MenuItem>
                      ))}
                    </TextField>
                    {floorPlans.length > 0 && (
                      <TextField
                        select
                        label="Planstand"
                        value={planId}
                        onChange={(e) => choose(floorId, Number(e.target.value))}
                        sx={{ flex: 2 }}
                      >
                        {floorPlans.map((p, i) => (
                          <MenuItem key={p.id} value={p.id} sx={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                            {p.name} · {new Date(p.createdAt).toLocaleString('de-DE')}
                            {i === 0 ? ' · neuester Upload' : ''}
                          </MenuItem>
                        ))}
                      </TextField>
                    )}
                  </Stack>
                  {requested && !floorPlans.some((p) => p.id === requested) ? (
                    <Alert severity="info">
                      Der angeforderte Planstand ist nicht mehr vorhanden. Angezeigt wird der neueste verfügbare Plan
                      dieser Etage.
                    </Alert>
                  ) : null}
                  {floorId > 0 && (
                    <QueryState query={floor}>
                      {(f) =>
                        !planId ? (
                          <Stack spacing={2} sx={{ py: 3 }}>
                            <Typography variant="h6">Noch kein Etagenplan für {f.name}</Typography>
                            <Typography color="text.secondary">
                              Die Räume sind weiterhin über die Raumliste erreichbar.
                            </Typography>
                            {canWrite && (
                              <Button variant="outlined" sx={{ alignSelf: 'start' }} onClick={() => setUpload(true)}>
                                Plan hochladen
                              </Button>
                            )}
                            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
                              {f.rooms?.map((r) => (
                                <Button key={r.id} component={RouterLink} to={`/rooms/${r.id}`}>
                                  {r.name}
                                </Button>
                              ))}
                            </Stack>
                          </Stack>
                        ) : (
                          <QueryState query={detail}>
                            {(p) => (
                              <PlanViewer
                                key={p.id}
                                plan={p}
                                rooms={f.rooms ?? []}
                                buildingId={b.id}
                                selectedRoomId={Number(params.get('roomId'))}
                                startEditing={editPlan === p.id}
                                onRemoved={() => {
                                  setEditPlan(undefined);
                                  setParams({ floorId: String(floorId) });
                                }}
                              />
                            )}
                          </QueryState>
                        )
                      }
                    </QueryState>
                  )}
                </Stack>
              )}
            </QueryState>
          )}
          {upload && (
            <PlanUpload
              floors={b.floors ?? []}
              initialFloorId={floorId}
              onClose={() => setUpload(false)}
              onSaved={(p) => {
                flushSync(() => setUpload(false));
                setEditPlan(p.id);
                setParams({ floorId: String(p.floorId), planId: String(p.id) });
                void qc.invalidateQueries({ queryKey: ['floor-plans'] });
              }}
            />
          )}
        </Box>
      )}
    </QueryState>
  );
}
