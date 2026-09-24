import { useCallback, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Box, Button, Card, CardContent, Chip, Grid, Typography } from '@mui/material';
import PrintIcon from '@mui/icons-material/Print';
import EditIcon from '@mui/icons-material/Edit';
import CableIcon from '@mui/icons-material/Cable';
import SettingsInputHdmiIcon from '@mui/icons-material/SettingsInputHdmi';
import EjectIcon from '@mui/icons-material/Eject';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import { api } from '../api/client';
import { queryKeys, useDetail, useOutlets, useRacks, useRooms } from '../api/queries';
import { useRole } from '../lib/useRole';
import { useCrudDialog } from '../lib/useCrudDialog';
import { useRecentlyOpened } from '../lib/useRecentlyOpened';
import { errorMessage } from '../lib/format';
import { panelPortPath } from '../lib/chain';
import { toast } from '../lib/toast';
import { patchPanelMediumLabel } from '../lib/labels';
import { PageHeader } from '../components/PageHeader';
import { rackCrumbs } from '../components/Breadcrumbs';
import { QueryState } from '../components/QueryState';
import { EntityLink } from '../components/EntityLink';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { HistoryPanel } from '../components/HistoryPanel';
import { QrLabelsDialog } from '../components/QrLabelsDialog';
import { PanelPortCell, PanelPortLegend } from '../components/patchpanel/PanelPortCell';
import { PanelPortDrawer } from '../components/patchpanel/PanelPortDrawer';
import { BulkPatchDialog } from '../components/patchpanel/BulkPatchDialog';
import { AssignOutletsDialog } from '../components/patchpanel/AssignOutletsDialog';
import {
  EMPTY_PANEL_FORM,
  PatchPanelFormFields,
  panelToForm,
  panelToPayload,
  validatePanelForm,
  type PanelForm,
} from '../components/patchpanel/PatchPanelFormFields';
import type { PatchPanel, Rack } from '../types';

// ACHTUNG: `?port=` trägt hier die PORTNUMMER (steht auf dem Etikett), nicht die
// Port-ID wie auf der Switch-Detailseite – siehe `panelPortPath` in lib/chain.ts.
const PORT_PARAM = 'port';

export function PatchPanelDetail() {
  const { id } = useParams();
  const q = useDetail<PatchPanel>(queryKeys.patchpanels.detail(id), `/patchpanels/${id}`);
  return (
    <QueryState
      query={q}
      backTo="/patchpanels"
      backLabel="Zurück zu den Patchfeldern"
      notFoundTitle="Patchfeld nicht gefunden"
    >
      {(panel) => <PanelView panel={panel} />}
    </QueryState>
  );
}

function PanelView({ panel }: { panel: PatchPanel }) {
  const qc = useQueryClient();
  const { canWrite } = useRole();
  const [searchParams, setSearchParams] = useSearchParams();
  const [qrOpen, setQrOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [confirmEject, setConfirmEject] = useState(false);

  // Standortkette: aus der Detailantwort (rack.room), sonst aus der Rack-Liste
  // (der Einzelabruf liefert das Rack derzeit ohne Raumkette). Die Rack-Liste
  // braucht außerdem der Bearbeiten-Dialog.
  const needRackChain = panel.rackId != null && !panel.rack?.room;
  const { data: racks } = useRacks({ enabled: needRackChain || canWrite });
  const rack: Rack | null | undefined = panel.rack?.room
    ? panel.rack
    : (racks?.find((r) => r.id === panel.rackId) ?? panel.rack);
  const siteId = rack?.room?.floor?.building?.site?.id;

  const { data: rooms } = useRooms({ enabled: canWrite });
  const { data: outlets } = useOutlets({ enabled: canWrite });

  useRecentlyOpened({
    path: `/patchpanels/${panel.id}`,
    label: panel.name,
    type: 'Patchfeld',
    sub: [rack?.name, rack?.room?.name].filter(Boolean).join(' · ') || undefined,
  });

  const ports = useMemo(() => [...(panel.ports ?? [])].sort((a, b) => a.number - b.number), [panel.ports]);
  // Der geöffnete Port steht in der URL (`?port=<Nummer>`), damit Deep-Links aus Kette,
  // Patchplan und QR-Etikett funktionieren und Zurück/Vor des Browsers den Drawer mitführen.
  // Ungültige Werte (kein solcher Port) werden still ignoriert.
  const portParam = searchParams.get(PORT_PARAM);
  const selectedNumber = portParam != null && /^\d+$/.test(portParam) ? Number(portParam) : null;
  const selected = selectedNumber == null ? null : (ports.find((p) => p.number === selectedNumber) ?? null);
  const setPort = useCallback(
    (portNumber: number | null) => {
      setSearchParams(
        (p) => {
          if (portNumber == null) p.delete(PORT_PARAM);
          else p.set(PORT_PARAM, String(portNumber));
          return p;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );
  const closeDrawer = useCallback(() => setPort(null), [setPort]);
  const fiber = panel.medium === 'FIBER';
  const connected = ports.filter((p) => p.switchPort && (p.outlet || p.linkedPanelPort)).length;
  const free = ports.filter((p) => !p.switchPort && !p.outlet && !p.linkedPanelPort).length;

  // Ein Etikett je Port; der QR-Code öffnet direkt den Port-Bereich.
  const qrLabels = useMemo(
    () =>
      ports.map((p) => ({
        id: p.id,
        title: `${panel.name} · Port ${p.number}`,
        sub: p.outlet?.label ?? p.note ?? undefined,
        path: panelPortPath(panel.id, p.number),
      })),
    [ports, panel.id, panel.name],
  );

  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: queryKeys.patchpanels.detail(panel.id) });
  }, [qc, panel.id]);

  // Stammdaten bearbeiten – derselbe Dialog wie in der Liste.
  const crud = useCrudDialog<PatchPanel, PanelForm>({
    endpoint: '/patchpanels',
    invalidate: [queryKeys.patchpanels.detail(panel.id), queryKeys.patchpanels.all, queryKeys.racks.details],
    empty: EMPTY_PANEL_FORM,
    toForm: panelToForm,
    toPayload: (f, { editing }) => panelToPayload(f, editing),
    validate: validatePanelForm,
    entityLabel: 'Patchfeld',
  });
  const openEdit = () => crud.openEdit(rack && rack !== panel.rack ? { ...panel, rack } : panel);

  const eject = useMutation({
    mutationFn: async () => (await api.post(`/patchpanels/${panel.id}/remove-from-rack`)).data,
    onSuccess: () => {
      toast.success('Patchfeld aus dem Rack entfernt.');
      setConfirmEject(false);
      refresh();
      void qc.invalidateQueries({ queryKey: queryKeys.patchpanels.all });
      void qc.invalidateQueries({ queryKey: queryKeys.racks.details });
    },
  });

  return (
    <Box>
      <PageHeader
        breadcrumbs={[...rackCrumbs(rack), { label: panel.name }]}
        icon={<CableIcon />}
        title={panel.name}
        meta={
          <>
            <Chip
              size="small"
              variant="outlined"
              color={fiber ? 'info' : 'default'}
              label={patchPanelMediumLabel[panel.medium ?? 'COPPER']}
            />
            <Chip size="small" label={`${panel.portCount} Ports`} />
          </>
        }
        subtitle={
          <>
            {rack ? (
              // Ohne Beschriftung „Rack": Racknamen enthalten das Wort meist selbst („Rack OG2-A").
              <>
                <EntityLink to={`/racks/${rack.id}`}>{rack.name}</EntityLink>
                {panel.rackPosition ? ` · Position ${panel.rackPosition} HE` : ' · nicht positioniert'}
              </>
            ) : (
              'Keinem Rack zugeordnet'
            )}
            {rack?.room && (
              <>
                {' '}
                · Raum <EntityLink to={`/rooms/${rack.room.id}`}>{rack.room.name}</EntityLink>
              </>
            )}
            {panel.description && (
              <Box component="span" sx={{ display: 'block' }}>
                {panel.description}
              </Box>
            )}
          </>
        }
        actions={
          <>
            <Button startIcon={<PrintIcon />} onClick={() => window.print()}>
              Drucken
            </Button>
            <Button startIcon={<QrCode2Icon />} disabled={ports.length === 0} onClick={() => setQrOpen(true)}>
              QR-Etiketten je Port
            </Button>
            {canWrite && panel.rackId != null && (
              <Button startIcon={<EjectIcon />} onClick={() => setConfirmEject(true)}>
                Aus Rack entfernen
              </Button>
            )}
            {canWrite && (
              <Button startIcon={<SettingsInputHdmiIcon />} onClick={() => setAssignOpen(true)}>
                Datendosen zuordnen
              </Button>
            )}
            {canWrite && (
              <Button startIcon={<CableIcon />} onClick={() => setBulkOpen(true)}>
                Patchen
              </Button>
            )}
            {canWrite && (
              <Button variant="contained" startIcon={<EditIcon />} onClick={openEdit}>
                Bearbeiten
              </Button>
            )}
          </>
        }
      />

      <Card sx={{ mb: 2 }}>
        <CardContent>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              mb: 1,
            }}
          >
            {connected} durchgehend verbunden · {free} frei · Klick auf einen Port öffnet die Details
          </Typography>
          <Box
            role="group"
            aria-label={`Ports des Patchfelds ${panel.name}`}
            sx={(t) => ({
              display: 'flex',
              flexWrap: 'wrap',
              gap: 0.7,
              p: 1,
              bgcolor: t.palette.surfaces.portGrid,
              borderRadius: 2,
            })}
          >
            {ports.map((p) => (
              <PanelPortCell
                key={p.id}
                port={p}
                fiber={fiber}
                selected={p.id === selected?.id}
                onClick={() => setPort(p.number)}
              />
            ))}
          </Box>
          <PanelPortLegend />
        </CardContent>
      </Card>

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 6 }}>
          <Card>
            <CardContent>
              <Typography variant="h6" gutterBottom>
                Verlauf
              </Typography>
              <HistoryPanel objectType="PatchPanels" objectId={panel.id} />
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      <PanelPortDrawer
        panel={panel}
        port={selected}
        siteId={siteId}
        canEdit={canWrite}
        onClose={closeDrawer}
        onChanged={refresh}
      />

      <QrLabelsDialog
        open={qrOpen}
        title={`QR-Etiketten – ${panel.name} (Ports)`}
        labels={qrLabels}
        onClose={() => setQrOpen(false)}
      />

      {canWrite && (
        <>
          <BulkPatchDialog
            open={bulkOpen}
            onClose={() => setBulkOpen(false)}
            panel={panel}
            siteId={siteId}
            onApplied={refresh}
          />
          <AssignOutletsDialog
            open={assignOpen}
            onClose={() => setAssignOpen(false)}
            panel={panel}
            rooms={rooms ?? []}
            outlets={outlets ?? []}
            canCreateRoom={canWrite}
            onApplied={refresh}
          />
          <FormDialog {...crud.dialogProps} title="Patchfeld bearbeiten" maxWidth="md">
            <PatchPanelFormFields
              form={crud.form}
              patch={crud.patch}
              editing={crud.editing}
              racks={racks ?? []}
              rooms={rooms ?? []}
              outlets={outlets ?? []}
              canWrite={canWrite}
              onOutletsChange={() => undefined}
            />
          </FormDialog>
          <ConfirmDialog
            open={confirmEject}
            title="Aus Rack entfernen"
            message={`Patchfeld „${panel.name}" aus dem Rack${rack ? ` „${rack.name}"` : ''} entnehmen? Die Verkabelung bleibt erhalten, nur Rack und Position werden gelöscht.`}
            confirmLabel="Entfernen"
            loading={eject.isPending}
            error={eject.error ? errorMessage(eject.error) : undefined}
            onConfirm={() =>
              eject.mutateAsync().then(
                () => undefined,
                () => undefined,
              )
            }
            onCancel={() => setConfirmEject(false)}
          />
        </>
      )}
    </Box>
  );
}
