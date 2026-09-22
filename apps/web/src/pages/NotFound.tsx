import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, Stack } from '@mui/material';
import ExploreOffIcon from '@mui/icons-material/ExploreOff';
import { EmptyState } from '../components/EmptyState';

/** Freundliche 404-Seite für unbekannte Routen (statt stiller Weiterleitung). */
export function NotFound() {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '60vh' }}>
      <EmptyState
        icon={<ExploreOffIcon fontSize="inherit" />}
        title="Diese Seite wurde nicht gefunden"
        description="Der aufgerufene Link existiert nicht (mehr) oder wurde verschoben."
        action={
          <Stack direction="row" spacing={1}>
            <Button variant="contained" component={RouterLink} to="/">
              Zum Dashboard
            </Button>
            <Button variant="outlined" onClick={() => window.history.back()}>
              Zurück
            </Button>
          </Stack>
        }
      />
    </Box>
  );
}
