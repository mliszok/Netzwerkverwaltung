import { useQuery } from '@tanstack/react-query';
import {
  Box, Card, CardContent, Chip, LinearProgress, Table, TableBody, TableCell, TableHead,
  TableRow, Typography,
} from '@mui/material';
import { api } from '../api/client';
import type { Vlan } from '../types';

export function Vlans() {
  const { data, isLoading } = useQuery({
    queryKey: ['vlans'],
    queryFn: async () => (await api.get<Vlan[]>('/vlans')).data,
  });

  return (
    <Box>
      <Typography variant="h5" sx={{ mb: 2 }}>VLANs</Typography>
      <Card>
        <CardContent>
          {isLoading ? (
            <LinearProgress />
          ) : (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Farbe</TableCell>
                  <TableCell>VLAN-ID</TableCell>
                  <TableCell>Name</TableCell>
                  <TableCell>Beschreibung</TableCell>
                  <TableCell align="right">Ports</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data?.map((v) => (
                  <TableRow key={v.id} hover>
                    <TableCell>
                      <Box sx={{ width: 20, height: 20, borderRadius: '50%', bgcolor: v.color }} />
                    </TableCell>
                    <TableCell>{v.vlanId}</TableCell>
                    <TableCell>{v.name}</TableCell>
                    <TableCell>{v.description}</TableCell>
                    <TableCell align="right"><Chip size="small" label={v._count?.ports ?? 0} /></TableCell>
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
