import { Link as RouterLink } from 'react-router-dom';
import { Button, Card, CardContent, Stack, Typography } from '@mui/material';
import { useEquipment } from './queries';
export function RoomEquipment({ roomId }: { roomId: number }) {
  const q = useEquipment();
  const entries = q.data?.filter((e) => e.roomId === roomId && e.kind !== 'device');
  if (!entries?.length) return null;
  return (
    <Card sx={{ mt: 2 }}>
      <CardContent>
        <Typography variant="h6">Infrastruktur im Raum</Typography>
        <Stack spacing={1}>
          {entries.map((e) => (
            <Button
              key={e.id}
              component={RouterLink}
              to={`/equipment/${e.id}`}
              sx={{ justifyContent: 'start', textTransform: 'none' }}
            >
              {e.name} · {e.type.name}
            </Button>
          ))}
        </Stack>
      </CardContent>
    </Card>
  );
}
