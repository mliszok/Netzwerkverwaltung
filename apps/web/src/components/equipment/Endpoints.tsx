import { useState } from 'react';
import { flushSync } from 'react-dom';
import { Link as RouterLink } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Autocomplete, Box, Button, Chip, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { api } from '../../api/client';
import { errorMessage } from '../../lib/format';
import { FormDialog } from '../FormDialog';
import { ConfirmDialog } from '../ConfirmDialog';
import { useEquipmentCatalog } from './queries';
import { CATEGORY_LABELS, peerName, type Endpoint, type Equipment, type Values } from './types';
const ATTRIBUTE_LABELS: Record<string, string> = {
  voltage: 'Spannung (V)',
  maxCurrent: 'Maximalstrom (A)',
  phase: 'Phase',
  group: 'Ausgangsgruppe',
  circuit: 'Stromkreis',
  video: 'Videoanschluss',
  keyboard: 'Tastatur/Maus',
  adapter: 'Adapter',
  adapterSerial: 'Adapter-Seriennummer',
  channel: 'Kanal',
  standard: 'Schnittstellenstandard',
  baudRate: 'Baudrate (Bd)',
  dataBits: 'Datenbits',
  parity: 'Parität',
  stopBits: 'Stoppbits',
  channels: 'Kanäle',
  provider: 'Provider',
  speed: 'Geschwindigkeit',
  poeStandard: 'PoE-Standard',
  poeLimit: 'PoE-Grenze (W)',
};
function EndpointForm({
  equipment,
  endpoint,
  onClose,
}: {
  equipment: Equipment;
  endpoint: Endpoint | null;
  onClose: () => void;
}) {
  const catalog = useEquipmentCatalog(),
    qc = useQueryClient();
  const [name, setName] = useState(endpoint?.name ?? ''),
    [category, setCategory] = useState(
      endpoint?.category ??
        (equipment.type.capabilities.power
          ? 'POWER'
          : equipment.type.capabilities.kvm
            ? 'KVM'
            : equipment.type.capabilities.console
              ? 'CONSOLE'
              : 'NETWORK'),
    ),
    [connector, setConnector] = useState(endpoint?.connector ?? ''),
    [role, setRole] = useState(endpoint?.role ?? ''),
    [direction, setDirection] = useState(endpoint?.direction ?? 'BIDIRECTIONAL'),
    [attributes, setAttributes] = useState<Values>(endpoint?.attributes ?? {});
  const snapshot = JSON.stringify({ name, category, connector, role, direction, attributes }),
    [baseline, setBaseline] = useState(snapshot);
  const save = useMutation({
    mutationFn: async (): Promise<unknown> =>
      endpoint
        ? api.patch(`/equipment/${equipment.id}/endpoints/${endpoint.id}`, {
            name,
            category,
            connector,
            role,
            direction,
            attributes,
            expectedUpdatedAt: endpoint.updatedAt,
          })
        : api.post(`/equipment/${equipment.id}/endpoints`, { name, category, connector, role, direction, attributes }),
    onSuccess: async () => {
      flushSync(() => setBaseline(snapshot));
      onClose();
      await qc.invalidateQueries({ queryKey: ['equipment'] });
      await qc.invalidateQueries({ queryKey: ['equipment-endpoints'] });
    },
  });
  const attrs =
    category === 'POWER'
      ? [
          ['voltage', 'Spannung (V)'],
          ['maxCurrent', 'Maximalstrom (A)'],
          ['phase', 'Phase'],
          ['group', 'Ausgangsgruppe'],
          ['circuit', 'Stromkreis'],
        ]
      : category === 'KVM'
        ? [
            ['video', 'Videoanschluss'],
            ['keyboard', 'Tastatur-/Mausanschluss'],
            ['adapter', 'Adaptermodell'],
            ['adapterSerial', 'Adapter-Seriennummer'],
            ['channel', 'Kanal'],
          ]
        : category === 'CONSOLE'
          ? [
              ['standard', 'Schnittstellenstandard'],
              ['baudRate', 'Baudrate (Bd)'],
              ['dataBits', 'Datenbits'],
              ['parity', 'Parität'],
              ['stopBits', 'Stoppbits'],
            ]
          : category === 'TELEPHONY'
            ? [
                ['channels', 'Kanäle'],
                ['provider', 'Provider'],
              ]
            : [
                ['speed', 'Geschwindigkeit'],
                ['poeStandard', 'PoE-Standard'],
                ['poeLimit', 'PoE-Grenze (W)'],
              ];
  return (
    <FormDialog
      open
      title={endpoint ? 'Anschluss bearbeiten' : 'Anschluss hinzufügen'}
      dirty={snapshot !== baseline}
      loading={save.isPending}
      error={save.isError ? errorMessage(save.error) : undefined}
      onCancel={onClose}
      onSubmit={() => save.mutateAsync().then(() => undefined)}
    >
      <Stack spacing={2} sx={{ mt: 1 }}>
        <TextField label="Anschlussbezeichnung" required value={name} onChange={(e) => setName(e.target.value)} />
        <TextField
          select
          label="Anschlussfunktion"
          value={category}
          disabled={!!endpoint?.portId}
          onChange={(e) => {
            setCategory(e.target.value);
            setConnector('');
            setAttributes({});
          }}
        >
          {Object.entries(CATEGORY_LABELS)
            .filter(([key]) => key !== 'NETWORK' || !equipment.switch || !!endpoint?.portId)
            .map(([key, label]) => (
              <MenuItem key={key} value={key}>
                {label}
              </MenuItem>
            ))}
        </TextField>
        <TextField
          select
          label="Stecker / Anschlussform"
          required
          value={connector}
          onChange={(e) => setConnector(e.target.value)}
        >
          {catalog.data?.connectors[category]?.map((c) => (
            <MenuItem key={c} value={c}>
              {c}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          label="Rolle / Zweck"
          value={role}
          onChange={(e) => setRole(e.target.value)}
          helperText="Zum Beispiel LAN, WAN, Management, Einspeisung A, Netzteil 1 oder Computerkanal"
        />
        <TextField select label="Richtung" value={direction} onChange={(e) => setDirection(e.target.value)}>
          <MenuItem value="INPUT">Eingang / Verbraucher</MenuItem>
          <MenuItem value="OUTPUT">Ausgang / Quelle</MenuItem>
          <MenuItem value="BIDIRECTIONAL">Beidseitig</MenuItem>
        </TextField>
        {attrs.map(([key, label]) => (
          <TextField
            key={key}
            label={label}
            value={attributes[key] ?? ''}
            onChange={(e) => setAttributes((a) => ({ ...a, [key]: e.target.value }))}
          />
        ))}
        <Alert severity="info">
          Die Anschlussfunktion bestimmt die Zuordnung. Ein serieller RJ45- oder KVM-Anschluss wird nicht als
          Ethernet-Port behandelt.
        </Alert>
      </Stack>
    </FormDialog>
  );
}
function ConnectForm({ endpoint, onClose }: { endpoint: Endpoint; onClose: () => void }) {
  const qc = useQueryClient(),
    q = useQuery({
      queryKey: ['equipment-endpoints'],
      queryFn: async () => (await api.get<Endpoint[]>('/equipment/endpoints')).data,
    });
  const [target, setTarget] = useState<Endpoint | null>(null),
    [cableId, setCableId] = useState(''),
    [note, setNote] = useState('');
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: async () => {
      if (!target) throw new Error('Bitte einen Gegenanschluss auswählen.');
      return api.post('/equipment/connections', { aId: endpoint.id, bId: target.id, cableId, note });
    },
    onSuccess: async () => {
      flushSync(() => setSaved(true));
      onClose();
      await qc.invalidateQueries({ queryKey: ['equipment'] });
      await qc.invalidateQueries({ queryKey: ['switches'] });
      await qc.invalidateQueries({ queryKey: ['equipment-endpoints'] });
    },
  });
  return (
    <FormDialog
      open
      title={`${endpoint.name} verbinden`}
      dirty={!saved && (!!target || !!cableId || !!note)}
      loading={save.isPending}
      error={save.isError ? errorMessage(save.error) : undefined}
      onCancel={onClose}
      onSubmit={() => save.mutateAsync().then(() => undefined)}
      submitLabel="Verbinden"
    >
      <Stack spacing={2} sx={{ mt: 1 }}>
        {q.isError && (
          <Alert severity="error">
            Anschlüsse konnten nicht geladen werden.<Button onClick={() => void q.refetch()}>Erneut versuchen</Button>
          </Alert>
        )}
        <Autocomplete
          options={(q.data ?? [])
            .filter((e) => e.profileId !== endpoint.profileId && e.category === endpoint.category)
            .filter((e) => !(endpoint.category === 'NETWORK' && !e.portId && e.profile?.kind === 'device'))
            .sort((a, b) => peerName(a.profile).localeCompare(peerName(b.profile)))}
          groupBy={(e) => peerName(e.profile)}
          getOptionLabel={(e) => `${peerName(e.profile)} · ${e.name} · ${e.connector}`}
          value={target}
          getOptionDisabled={(e) =>
            !!e.connectionsA?.length ||
            !!e.connectionsB?.length ||
            !!e.port?.device ||
            !!e.port?.patchPanelPortId ||
            !!e.port?.linkedPortId ||
            (!!e.port?.status && e.port.status !== 'FREE') ||
            !(
              e.connector === endpoint.connector ||
              e.connector === 'Sonstige' ||
              endpoint.connector === 'Sonstige' ||
              ['C13|C14', 'C19|C20'].includes([e.connector, endpoint.connector].sort().join('|')) ||
              (e.category === 'NETWORK' &&
                [e.connector, endpoint.connector].every((c) =>
                  ['SFP', 'SFP+', 'SFP28', 'LC', 'SC', 'QSFP', 'QSFP28'].includes(c),
                ))
            ) ||
            (e.direction === endpoint.direction && e.direction !== 'BIDIRECTIONAL')
          }
          onChange={(_, next) => setTarget(next)}
          renderInput={(params) => (
            <TextField
              {...params}
              label="Gegenanschluss"
              required
              helperText="Belegte oder unpassende Anschlüsse sind ausgegraut. Weitere Anschlüsse können am Zielgerät angelegt werden."
            />
          )}
        />
        <TextField label="Kabelkennung" value={cableId} onChange={(e) => setCableId(e.target.value)} />
        <TextField label="Verbindungsnotiz" value={note} onChange={(e) => setNote(e.target.value)} />
      </Stack>
    </FormDialog>
  );
}
export function Endpoints({ equipment, canWrite }: { equipment: Equipment; canWrite: boolean }) {
  const qc = useQueryClient();
  const [edit, setEdit] = useState<Endpoint | null | undefined>(),
    [connect, setConnect] = useState<Endpoint>(),
    [remove, setRemove] = useState<Endpoint>(),
    [disconnect, setDisconnect] = useState<number>();
  const unlink = useMutation({
    mutationFn: (id: number) => api.delete(`/equipment/connections/${id}`),
    onSuccess: async () => {
      setDisconnect(undefined);
      await qc.invalidateQueries({ queryKey: ['equipment'] });
      await qc.invalidateQueries({ queryKey: ['switches'] });
      await qc.invalidateQueries({ queryKey: ['equipment-endpoints'] });
    },
  });
  const del = useMutation({
    mutationFn: (id: number) => api.delete(`/equipment/${equipment.id}/endpoints/${id}`),
    onSuccess: async () => {
      setRemove(undefined);
      await qc.invalidateQueries({ queryKey: ['equipment'] });
    },
  });
  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, justifyContent: 'space-between' }}>
        <Typography variant="h6">Anschlüsse & Beziehungen</Typography>
        {canWrite && <Button onClick={() => setEdit(null)}>Anschluss hinzufügen</Button>}
      </Stack>
      {!equipment.endpoints?.length && (
        <Typography color="text.secondary">Noch keine Anschlüsse dokumentiert.</Typography>
      )}
      {equipment.endpoints?.map((e) => {
        const c = e.connectionsA?.[0] ?? e.connectionsB?.[0],
          peer = e.connectionsA?.[0]?.b ?? e.connectionsB?.[0]?.a;
        const occupied = !!c || !!e.port?.device || !!e.port?.patchPanelPortId || !!e.port?.linkedPortId;
        return (
          <Paper key={e.id} variant="outlined" sx={{ p: 2 }}>
            <Stack spacing={1}>
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
                <Typography sx={{ fontWeight: 600, flex: '1 1 120px' }}>{e.name}</Typography>
                <Chip label={CATEGORY_LABELS[e.category]} size="small" />
                <Chip label={e.connector} size="small" />
                <Typography variant="body2">
                  {e.role} · {e.direction === 'INPUT' ? 'Eingang' : e.direction === 'OUTPUT' ? 'Ausgang' : 'Beidseitig'}
                </Typography>
              </Stack>
              {peer && (
                <Button
                  component={RouterLink}
                  to={`/equipment/${peer.profileId}`}
                  sx={{ alignSelf: 'start', textTransform: 'none' }}
                >
                  {peerName(peer.profile)} · {peer.name}
                </Button>
              )}
              {c && (
                <Typography variant="body2">
                  {c.cableId ? `Kabel: ${c.cableId}` : ''} {c.note}
                </Typography>
              )}
              {occupied && !c && (
                <Typography variant="body2">Über die bestehende Netzwerkverkabelung verbunden.</Typography>
              )}
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                {Object.entries(e.attributes)
                  .filter(([, v]) => v !== '')
                  .map(([key, v]) => (
                    <Chip key={key} label={`${ATTRIBUTE_LABELS[key] ?? key}: ${String(v)}`} size="small" />
                  ))}
              </Box>
              {canWrite && (
                <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
                  <Button onClick={() => setEdit(e)}>Bearbeiten</Button>
                  {!occupied && <Button onClick={() => setConnect(e)}>Verbinden</Button>}
                  {c && (
                    <Button color="error" onClick={() => setDisconnect(c.id)}>
                      Trennen
                    </Button>
                  )}
                  {!e.portId && !e.sourceField && !occupied && (
                    <Button color="error" onClick={() => setRemove(e)}>
                      Anschluss entfernen
                    </Button>
                  )}
                </Stack>
              )}
            </Stack>
          </Paper>
        );
      })}
      {edit !== undefined && <EndpointForm equipment={equipment} endpoint={edit} onClose={() => setEdit(undefined)} />}
      {connect && <ConnectForm endpoint={connect} onClose={() => setConnect(undefined)} />}
      <ConfirmDialog
        open={!!remove}
        title="Anschluss entfernen?"
        message="Der unverbundene Anschluss wird entfernt."
        onCancel={() => setRemove(undefined)}
        onConfirm={() => del.mutateAsync(remove!.id).then(() => undefined)}
        error={del.isError ? errorMessage(del.error) : undefined}
        loading={del.isPending}
        destructive
      />
      <ConfirmDialog
        open={disconnect !== undefined}
        title="Verbindung trennen?"
        message="Die dokumentierte Zuordnung wird aufgehoben. Geräte und Anschlüsse bleiben erhalten."
        onCancel={() => setDisconnect(undefined)}
        onConfirm={() => unlink.mutateAsync(disconnect!).then(() => undefined)}
        loading={unlink.isPending}
        error={unlink.isError ? errorMessage(unlink.error) : undefined}
        destructive
      />
    </Stack>
  );
}
