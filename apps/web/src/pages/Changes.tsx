import { useQuery } from '@tanstack/react-query';
import {
  Box, Card, CardContent, Chip, LinearProgress, Stack, Table, TableBody, TableCell,
  TableHead, TableRow, Typography,
} from '@mui/material';
import { api } from '../api/client';
import type { AuditEntry } from '../types';

const actionColor: Record<string, 'success' | 'info' | 'error' | 'default'> = {
  CREATE: 'success',
  UPDATE: 'info',
  DELETE: 'error',
};

const actionLabel: Record<string, string> = {
  CREATE: 'Angelegt',
  UPDATE: 'Geändert',
  DELETE: 'Gelöscht',
};

export function Changes() {
  const { data, isLoading } = useQuery({
    queryKey: ['audit'],
    queryFn: async () => (await api.get<AuditEntry[]>('/audit', { params: { take: 500 } })).data,
  });

  return (
    <Box>
      <Stack direction="row" alignItems="center" sx={{ mb: 2 }}>
        <Typography variant="h5">Änderungen</Typography>
        <Box sx={{ flex: 1 }} />
        {data && (
          <Typography variant="body2" color="text.secondary">{data.length} Einträge</Typography>
        )}
      </Stack>
      <Card>
        <CardContent>
          {isLoading ? (
            <LinearProgress />
          ) : !data?.length ? (
            <Typography variant="body2" color="text.secondary">Noch keine Änderungen.</Typography>
          ) : (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Zeitpunkt</TableCell>
                  <TableCell>Objekt</TableCell>
                  <TableCell>Aktion</TableCell>
                  <TableCell>Benutzer</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data.map((c) => (
                  <TableRow key={c.id} hover>
                    <TableCell>{new Date(c.createdAt).toLocaleString('de-DE')}</TableCell>
                    <TableCell>{c.objectType} #{c.objectId}</TableCell>
                    <TableCell>
                      <Chip size="small" color={actionColor[c.action] ?? 'default'}
                        label={actionLabel[c.action] ?? c.action} />
                    </TableCell>
                    <TableCell>{c.user?.name ?? 'System'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </Box>
  );
}
