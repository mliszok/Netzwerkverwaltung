import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Alert, Box, Card, CardContent, Chip, LinearProgress, List, ListItemButton, ListItemText, Typography,
} from '@mui/material';
import { api } from '../api/client';
import type { ConsistencyReport } from '../types';

const TYPE_LABEL: Record<string, string> = {
  PORT_OHNE_GEGENSTELLE: 'Port ohne Patchfeld',
  PORT_OHNE_VLAN: 'Port ohne VLAN',
  DOSE_DEFEKT: 'Dose defekt',
  DOSE_OHNE_PATCHFELD: 'Dose ohne Patchfeld',
  GERAET_OHNE_DOSE: 'Gerät ohne Dose',
};

export function Consistency() {
  const navigate = useNavigate();
  const { data, isLoading } = useQuery({
    queryKey: ['consistency'],
    queryFn: async () => (await api.get<ConsistencyReport>('/dashboard/consistency')).data,
  });

  return (
    <Box>
      <Typography variant="h5" sx={{ mb: 2 }}>Konsistenzprüfung</Typography>
      <Card>
        <CardContent>
          {isLoading || !data ? (
            <LinearProgress />
          ) : data.count === 0 ? (
            <Alert severity="success">Keine Dokumentationsfehler gefunden.</Alert>
          ) : (
            <>
              <Alert severity="warning" sx={{ mb: 1 }}>{data.count} Hinweise gefunden</Alert>
              <List dense>
                {data.issues.map((iss, i) => (
                  <ListItemButton
                    key={i}
                    disabled={!iss.link}
                    onClick={() => iss.link && navigate(iss.link)}
                  >
                    <Chip size="small" label={TYPE_LABEL[iss.type] ?? iss.type} color="warning" variant="outlined" sx={{ mr: 1.5 }} />
                    <ListItemText primary={iss.message} />
                  </ListItemButton>
                ))}
              </List>
            </>
          )}
        </CardContent>
      </Card>
    </Box>
  );
}
