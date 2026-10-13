import { useState } from 'react';
import { Link as RouterLink, useParams, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { HistoryPanel } from '../components/HistoryPanel';
import { ObjectResources } from '../components/ObjectResources';
import { EquipmentForm } from '../components/equipment/EquipmentForm';
import { EquipmentIcon } from '../components/equipment/EquipmentIcon';
import { Endpoints } from '../components/equipment/Endpoints';
import { FieldSummary } from '../components/equipment/DynamicFields';
import { useEquipmentDetail } from '../components/equipment/queries';
import { fieldVisible, type Equipment } from '../components/equipment/types';
import { useRole } from '../lib/useRole';
import { api } from '../api/client';
import { errorMessage } from '../lib/format';
import { ConfirmDialog } from '../components/ConfirmDialog';
export function EquipmentDetail() {
  const id = Number(useParams().id),
    q = useEquipmentDetail(id),
    { canWrite, isAdmin } = useRole(),
    [edit, setEdit] = useState<Equipment>();
  const [converting, setConverting] = useState<Equipment>(),
    [remove, setRemove] = useState<Equipment>();
  const navigate = useNavigate(),
    qc = useQueryClient();
  const del = useMutation({
    mutationFn: (e: Equipment) => api.delete(`/equipment/${e.id}`, { params: { expectedUpdatedAt: e.updatedAt } }),
    onSuccess: async () => {
      setRemove(undefined);
      navigate('/equipment');
      await qc.invalidateQueries({ queryKey: ['equipment'] });
    },
  });
  return (
    <QueryState query={q} backTo="/equipment" backLabel="Zum Inventar" notFoundTitle="Gerät nicht gefunden">
      {(e) => {
        const sections = [
          ...new Set(
            e.type.fields
              .filter(
                (f) =>
                  fieldVisible(f, e.values) &&
                  e.values[f.key] != null &&
                  e.values[f.key] !== '' &&
                  (!Array.isArray(e.values[f.key]) || (e.values[f.key] as unknown[]).length > 0),
              )
              .map((f) => f.section),
          ),
        ];
        const missing = e.type.fields.filter(
          (f) =>
            fieldVisible(f, e.values) &&
            f.required &&
            (e.values[f.key] === undefined || e.values[f.key] === null || e.values[f.key] === ''),
        );
        return (
          <Box>
            <PageHeader
              title={e.name}
              icon={<EquipmentIcon icon={e.type.icon} color={e.type.color} />}
              breadcrumbs={[{ label: 'Infrastruktur & Inventar', to: '/equipment' }, { label: e.type.name }]}
              meta={<Chip label={e.type.name} size="small" />}
              actionItems={[
                ...(canWrite ? [{ key: 'edit', label: 'Bearbeiten', primary: true, onClick: () => setEdit(e) }] : []),
                ...(isAdmin
                  ? [
                      { key: 'convert', label: 'Erfassungsbereich umwandeln', onClick: () => setConverting(e) },
                      { key: 'delete', label: 'Löschen', onClick: () => setRemove(e) },
                    ]
                  : []),
              ]}
            />
            <Stack spacing={2}>
              {missing.length > 0 && (
                <Alert severity="warning">
                  Bitte ergänzen: {missing.map((f) => f.label).join(', ')}. Bestehende Angaben und Verbindungen bleiben
                  erhalten.
                </Alert>
              )}
              {e.type.archived && <Alert severity="info">Dieser Gerätetyp ist für neue Geräte deaktiviert.</Alert>}
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
                {e.objectUrl && (
                  <Button component={RouterLink} to={e.objectUrl}>
                    {e.kind === 'switch'
                      ? 'Netzwerkports / SNMP öffnen'
                      : e.kind === 'device'
                        ? 'Geräteanschluss öffnen'
                        : 'Rack öffnen'}
                  </Button>
                )}
                {e.roomId && (
                  <Button component={RouterLink} to={`/rooms/${e.roomId}`}>
                    Raumübersicht öffnen
                  </Button>
                )}
              </Stack>
              <Typography color="text.secondary">
                {[e.room?.floor?.building.site.name, e.room?.floor?.building.name, e.room?.floor?.name, e.room?.name]
                  .filter(Boolean)
                  .join(' / ') || 'Ohne Raumzuordnung'}
                {e.rackPosition
                  ? ` · HE ${e.rackPosition}`
                  : e.values.mountMode === 'Seitlich / 0U'
                    ? ' · 0U / seitlich'
                    : ''}
              </Typography>
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' },
                  gap: 2,
                }}
              >
                {sections.map((section) => (
                  <Card key={section}>
                    <CardContent>
                      <Typography variant="h6" sx={{ mb: 2 }}>
                        {section}
                      </Typography>
                      <FieldSummary fields={e.type.fields.filter((f) => f.section === section)} values={e.values} />
                    </CardContent>
                  </Card>
                ))}
              </Box>
              <Card>
                <CardContent>
                  <Endpoints equipment={e} canWrite={canWrite} />
                </CardContent>
              </Card>
              <Card>
                <CardContent>
                  <HistoryPanel objectType="Equipment" objectId={e.id} defaultCollapsed />
                </CardContent>
              </Card>
              {e.type.fields.some((f) => f.archived && e.values[f.key] != null) && (
                <Card>
                  <CardContent>
                    <Typography variant="h6">Archivierte Angaben</Typography>
                    <FieldSummary
                      fields={e.type.fields
                        .filter((f) => f.archived)
                        .map((f) => ({ ...f, archived: false, condition: undefined }))}
                      values={e.values}
                    />
                  </CardContent>
                </Card>
              )}
              <ObjectResources kind={e.kind} objectId={e.objectId} />
            </Stack>
            {edit && <EquipmentForm value={edit} onClose={() => setEdit(undefined)} onSaved={() => void q.refetch()} />}
            {converting && (
              <EquipmentForm
                value={converting}
                convert
                onClose={() => setConverting(undefined)}
                onSaved={() => void q.refetch()}
              />
            )}
            <ConfirmDialog
              open={!!remove}
              title="Gerät löschen?"
              message="Das Inventarobjekt und seine Zusatzdaten werden gelöscht. Verbundene Geräte müssen zuerst getrennt werden."
              onCancel={() => setRemove(undefined)}
              onConfirm={() => del.mutateAsync(remove!).then(() => undefined)}
              loading={del.isPending}
              error={del.isError ? errorMessage(del.error) : undefined}
              destructive
            />
          </Box>
        );
      }}
    </QueryState>
  );
}
