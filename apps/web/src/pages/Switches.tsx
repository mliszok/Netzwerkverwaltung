import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Box, Card, CardActionArea, CardContent, Chip, Grid, LinearProgress, Typography,
} from '@mui/material';
import RouterIcon from '@mui/icons-material/Router';
import { api } from '../api/client';
import type { SwitchModel } from '../types';

export function Switches() {
  const navigate = useNavigate();
  const { data, isLoading } = useQuery({
    queryKey: ['switches'],
    queryFn: async () => (await api.get<SwitchModel[]>('/switches')).data,
  });

  if (isLoading) return <LinearProgress />;

  return (
    <Box>
      <Typography variant="h5" sx={{ mb: 2 }}>Switches</Typography>
      <Grid container spacing={2}>
        {data?.map((sw) => (
          <Grid item xs={12} sm={6} md={4} key={sw.id}>
            <Card>
              <CardActionArea onClick={() => navigate(`/switches/${sw.id}`)}>
                <CardContent>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                    <RouterIcon color="primary" />
                    <Typography variant="h6">{sw.hostname}</Typography>
                  </Box>
                  <Typography variant="body2" color="text.secondary">
                    {sw.vendor} {sw.model}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {sw.managementIp}
                  </Typography>
                  <Box sx={{ mt: 1, display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                    <Chip size="small" label={`${sw._count?.ports ?? sw.portCount} Ports`} />
                    {sw.rack?.name && <Chip size="small" label={sw.rack.name} variant="outlined" />}
                  </Box>
                </CardContent>
              </CardActionArea>
            </Card>
          </Grid>
        ))}
      </Grid>
    </Box>
  );
}
