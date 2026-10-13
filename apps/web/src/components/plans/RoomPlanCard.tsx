import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Box, Button, Card, CardContent, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { api } from '../../api/client';
import { errorMessage } from '../../lib/format';
import type { FloorPlan } from './types';
import { RoomPlanOverlay } from './RoomPlanOverlay';
import { usePlanPreview } from './usePlanPreview';

interface RoomPlans {
  roomId: number;
  roomName: string;
  floorName: string;
  buildingId: number;
  latestPlanId: number | null;
  plans: FloorPlan[];
}
export function RoomPlanCard({ roomId }: { roomId: number }) {
  const q = useQuery({
    queryKey: ['floor-plans', 'room', roomId],
    queryFn: async () => (await api.get<RoomPlans>(`/floor-plans/room/${roomId}`)).data,
  });
  const [selected, setSelected] = useState<number>();
  if (q.isPending) return null;
  if (q.isError)
    return (
      <Card>
        <CardContent>
          <Alert severity="error">
            Etagenplan konnte nicht geladen werden: {errorMessage(q.error)}{' '}
            <Button onClick={() => void q.refetch()}>Erneut versuchen</Button>
          </Alert>
        </CardContent>
      </Card>
    );
  const p = q.data.plans.find((p) => p.id === selected) ?? q.data.plans[0];
  if (!p) return null;
  return (
    <Card>
      <CardContent>
        <Stack spacing={2}>
          <Typography variant="h6">Etagenplan · {q.data.roomName}</Typography>
          <Typography variant="body2" color="text.secondary">
            {q.data.floorName} · Der Raum ist hervorgehoben. Die genaue Position der Datendose ist nicht eingezeichnet.
          </Typography>
          {q.data.plans.length > 1 && (
            <TextField
              select
              label="Planstand mit Raumzuordnung"
              value={p.id}
              onChange={(e) => setSelected(Number(e.target.value))}
            >
              {q.data.plans.map((p) => (
                <MenuItem key={p.id} value={p.id} sx={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                  {p.name} · {new Date(p.createdAt).toLocaleString('de-DE')}
                </MenuItem>
              ))}
            </TextField>
          )}
          {p.id !== q.data.latestPlanId && (
            <Alert severity="warning">
              {q.data.plans.some((plan) => plan.id === q.data.latestPlanId)
                ? 'Älterer Planstand ausgewählt.'
                : 'Älterer Planstand: Auf dem neuesten Plan dieser Etage ist der Raum noch nicht zugeordnet.'}
            </Alert>
          )}
          <RoomPlanThumbnail key={p.id} plan={p} roomName={q.data.roomName} roomId={roomId} />
          <Button
            component={RouterLink}
            variant="outlined"
            to={`/buildings/${q.data.buildingId}/plans?floorId=${p.floorId}&planId=${p.id}&roomId=${roomId}`}
          >
            Raum im Etagenplan öffnen
          </Button>
        </Stack>
      </CardContent>
    </Card>
  );
}
function RoomPlanThumbnail({ plan, roomName, roomId }: { plan: FloorPlan; roomName: string; roomId: number }) {
  const preview = usePlanPreview(plan.id);
  const [imageError, setImageError] = useState(false);
  if (preview.error || imageError)
    return (
      <Alert severity="error">
        {preview.error || 'Planvorschau ist nicht lesbar.'}
        <Button
          onClick={() => {
            setImageError(false);
            preview.retry();
          }}
        >
          Erneut laden
        </Button>
      </Alert>
    );
  if (!preview.url) return <Typography role="status">Planvorschau wird geladen …</Typography>;
  return (
    <Box sx={{ position: 'relative', lineHeight: 0 }} aria-label={`Planvorschau für Raum ${roomName}`}>
      <Box
        component="img"
        src={preview.url}
        alt={`Etagenplan ${plan.name}, Raum ${roomName} hervorgehoben`}
        onError={() => setImageError(true)}
        sx={{ width: '100%', display: 'block', bgcolor: '#fff' }}
      />
      <RoomPlanOverlay areas={plan.areas ?? []} names={new Map([[roomId, roomName]])} selectedRoomId={roomId} />
    </Box>
  );
}
