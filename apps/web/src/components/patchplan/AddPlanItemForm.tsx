import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, Card, CardContent, Divider, MenuItem, Stack, TextField, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { api } from '../../api/client';
import { queryKeys, usePatchPanels, useSwitches } from '../../api/queries';
import { errorMessage } from '../../lib/format';
import { nodeKindLabel, patchPanelMediumLabel, patchPlanActionLabel } from '../../lib/labels';
import { EntitySelect, type EntityOption } from '../EntitySelect';
import type { PatchPanel, PatchPlanAction, PatchPlanItem, Port } from '../../types';

export interface AddPlanItemFormProps {
  planId: number;
  /** Bereits vorhandene Positionen (für „bereits im Plan" und geplante Trennungen). */
  items: PatchPlanItem[];
  onAdded: () => void;
}

/** Text zur aktuellen Belegung eines Switch-Ports. */
function switchPortOccupancy(p: Port): string | undefined {
  if (p.linkedPort) return `Uplink zu ${p.linkedPort.switch?.hostname ?? 'Netzwerkgeräte'} ${p.linkedPort.name}`;
  if (p.patchPanelPort)
    return `verbunden mit ${p.patchPanelPort.patchPanel?.name ?? 'Patchfeld'} · Port ${p.patchPanelPort.number}`;
  if (p.device) return `direktes Gerät: ${p.device.name}`;
  return undefined;
}

/**
 * Formular „Position hinzufügen" eines Patchplans (nur im Entwurf). Die Port-Auswahlen
 * zeigen die aktuelle Belegung: für CONNECT sind belegte Switch-/Patchfeld-Ports nicht
 * wählbar („– verbunden mit …"), für DISCONNECT nur gepatchte Switch-Ports. Positionen,
 * die der Plan schon enthält, sind als „bereits im Plan" gesperrt; eine im Plan
 * enthaltene Trennung gibt den betreffenden Port für eine spätere Verbindung frei.
 */
export function AddPlanItemForm({ planId, items, onAdded }: AddPlanItemFormProps) {
  const qc = useQueryClient();
  const [action, setAction] = useState<PatchPlanAction>('CONNECT');
  const [switchId, setSwitchId] = useState('');
  const [switchPortId, setSwitchPortId] = useState('');
  const [panelId, setPanelId] = useState('');
  const [panelPortId, setPanelPortId] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string>();

  const { data: switches } = useSwitches();
  const { data: panels } = usePatchPanels();
  const { data: ports, isFetching: portsLoading } = useQuery({
    queryKey: queryKeys.ports.bySwitch(switchId),
    queryFn: async () => (await api.get<Port[]>('/ports', { params: { switchId } })).data,
    enabled: switchId !== '',
  });
  const { data: panel, isFetching: panelLoading } = useQuery({
    queryKey: queryKeys.patchpanels.detail(panelId),
    queryFn: async () => (await api.get<PatchPanel>(`/patchpanels/${panelId}`)).data,
    enabled: panelId !== '',
  });

  // Was der Plan schon vorsieht: Switch-Ports je Aktion und Ziel-Panel-Ports.
  const planned = useMemo(() => {
    const connectSwitchPorts = new Set<number>();
    const disconnectSwitchPorts = new Set<number>();
    const panelPorts = new Set<number>();
    for (const it of items) {
      if (it.action === 'CONNECT') {
        connectSwitchPorts.add(it.switchPortId);
        if (it.patchPanelPortId != null) panelPorts.add(it.patchPanelPortId);
      } else {
        disconnectSwitchPorts.add(it.switchPortId);
      }
    }
    return { connectSwitchPorts, disconnectSwitchPorts, panelPorts };
  }, [items]);

  const add = useMutation({
    mutationFn: async () => {
      await api.post(`/patchplans/${planId}/items`, {
        action,
        switchPortId: Number(switchPortId),
        patchPanelPortId: action === 'CONNECT' ? Number(panelPortId) : undefined,
        note: note.trim() || undefined,
      });
    },
    onSuccess: async () => {
      setError(undefined);
      setSwitchPortId('');
      setPanelPortId('');
      setNote('');
      await qc.invalidateQueries({ queryKey: queryKeys.patchplans.all });
      onAdded();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const canAdd = switchPortId !== '' && (action === 'DISCONNECT' || panelPortId !== '');
  // Standort des gewählten Netzwerkgerätes → Patchfeld-Auswahl darauf einschränken.
  const switchSiteId = switches?.find((s) => String(s.id) === switchId)?.rack?.room?.floor?.building?.site?.id;

  const switchOptions = useMemo<EntityOption[]>(
    () =>
      (switches ?? []).map((s) => ({
        id: s.id,
        label: s.hostname,
        sub: [s.kind ? nodeKindLabel[s.kind] : null, s.rack?.room?.name].filter(Boolean).join(' · ') || undefined,
      })),
    [switches],
  );

  const portOptions = useMemo<EntityOption[]>(
    () =>
      (ports ?? []).map((p) => {
        const occ = switchPortOccupancy(p);
        const inPlanConnect = planned.connectSwitchPorts.has(p.id);
        const inPlanDisconnect = planned.disconnectSwitchPorts.has(p.id);
        let disabled: boolean;
        let sub = occ;
        if (action === 'CONNECT') {
          // Belegt, außer der Plan trennt den Port vorher.
          const freedByPlan = !!p.patchPanelPort && inPlanDisconnect;
          disabled = (!!occ && !freedByPlan) || inPlanConnect;
          if (inPlanConnect) sub = 'bereits im Plan (Verbinden)';
          else if (freedByPlan) sub = `${occ} – wird im Plan getrennt`;
          else if (!occ) sub = 'frei';
        } else {
          disabled = !p.patchPanelPort || inPlanDisconnect;
          if (inPlanDisconnect) sub = 'bereits im Plan (Trennen)';
          else if (!p.patchPanelPort) sub = occ ?? 'nicht gepatcht';
        }
        return { id: p.id, label: p.name, sub, disabled };
      }),
    [ports, action, planned],
  );

  const panelOptions = useMemo<EntityOption[]>(
    () =>
      (panels ?? [])
        .filter((p) => switchSiteId == null || p.rack?.room?.floor?.building?.site?.id === switchSiteId)
        .map((p) => ({
          id: p.id,
          label: p.name,
          sub:
            [p.medium ? patchPanelMediumLabel[p.medium] : null, p.rack?.name].filter(Boolean).join(' · ') || undefined,
        })),
    [panels, switchSiteId],
  );

  const panelPortOptions = useMemo<EntityOption[]>(
    () =>
      (panel?.ports ?? []).map((pp) => {
        const outletTxt = pp.outlet
          ? `Datendose ${pp.outlet.label}${pp.outlet.room ? ` · ${pp.outlet.room.name}` : ''}`
          : 'ohne Datendose';
        const sp = pp.switchPort;
        const inPlan = planned.panelPorts.has(pp.id);
        const freedByPlan = !!sp && planned.disconnectSwitchPorts.has(sp.id);
        let sub = outletTxt;
        let disabled = false;
        if (inPlan) {
          sub = `${outletTxt} – bereits im Plan`;
          disabled = true;
        } else if (pp.linkedPanelPort) {
          sub = `Strecke zu ${pp.linkedPanelPort.patchPanel?.name ?? 'Patchfeld'} · Port ${pp.linkedPanelPort.number}`;
          disabled = true;
        } else if (sp) {
          sub = `${outletTxt} – verbunden mit ${sp.switch?.hostname ?? 'Netzwerkgeräte'} ${sp.name}${freedByPlan ? ' (wird im Plan getrennt)' : ''}`;
          disabled = !freedByPlan;
        }
        return { id: pp.id, label: `Port ${pp.number}`, sub, disabled };
      }),
    [panel, planned],
  );

  return (
    <Card sx={{ displayPrint: 'none' }}>
      <CardContent>
        <Typography variant="subtitle1" sx={{ mb: 2 }}>
          Position hinzufügen
        </Typography>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(undefined)}>
            {error}
          </Alert>
        )}
        <Stack spacing={2}>
          <TextField
            select
            label="Aktion"
            value={action}
            size="small"
            sx={{ maxWidth: 240 }}
            onChange={(e) => {
              setAction(e.target.value as PatchPlanAction);
              setSwitchPortId('');
              setPanelPortId('');
            }}
          >
            <MenuItem value="CONNECT">{patchPlanActionLabel.CONNECT}</MenuItem>
            <MenuItem value="DISCONNECT">{patchPlanActionLabel.DISCONNECT}</MenuItem>
          </TextField>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <EntitySelect
              label="Netzwerkgeräte"
              value={switchId === '' ? '' : Number(switchId)}
              onChange={(id) => {
                setSwitchId(id === '' ? '' : String(id));
                setSwitchPortId('');
              }}
              placeholder="suchen…"
              options={switchOptions}
            />
            <EntitySelect
              label={portsLoading ? 'Ports werden geladen …' : 'Switch-Port'}
              disabled={switchId === ''}
              value={switchPortId === '' ? '' : Number(switchPortId)}
              onChange={(id) => setSwitchPortId(id === '' ? '' : String(id))}
              placeholder={action === 'CONNECT' ? 'freien Port wählen…' : 'gepatchten Port wählen…'}
              options={portOptions}
            />
          </Stack>

          {action === 'CONNECT' && (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <EntitySelect
                label="Patchfeld"
                value={panelId === '' ? '' : Number(panelId)}
                onChange={(id) => {
                  setPanelId(id === '' ? '' : String(id));
                  setPanelPortId('');
                }}
                placeholder="suchen…"
                options={panelOptions}
              />
              <EntitySelect
                label={panelLoading ? 'Ports werden geladen …' : 'Patchfeld-Port'}
                disabled={panelId === ''}
                value={panelPortId === '' ? '' : Number(panelPortId)}
                onChange={(id) => setPanelPortId(id === '' ? '' : String(id))}
                placeholder="Port mit Datendose wählen…"
                options={panelPortOptions}
              />
            </Stack>
          )}

          <TextField
            label="Notiz (optional)"
            value={note}
            size="small"
            fullWidth
            onChange={(e) => setNote(e.target.value)}
          />

          <Divider />
          <Box>
            <Button
              variant="contained"
              startIcon={<AddIcon />}
              disabled={!canAdd || add.isPending}
              onClick={() => add.mutate()}
            >
              Hinzufügen
            </Button>
          </Box>
        </Stack>
      </CardContent>
    </Card>
  );
}
