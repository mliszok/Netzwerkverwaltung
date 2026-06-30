import { Box, Button, Stack, Typography } from '@mui/material';
import { useNavigate } from 'react-router-dom';

/** Freundliche 404-Seite für unbekannte Routen (statt stiller Weiterleitung). */
export function NotFound() {
  const navigate = useNavigate();
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '60vh' }}>
      <Stack spacing={2} alignItems="center">
        <Typography variant="h2" color="text.secondary">404</Typography>
        <Typography variant="h6">Diese Seite wurde nicht gefunden.</Typography>
        <Typography variant="body2" color="text.secondary">
          Der aufgerufene Link existiert nicht (mehr) oder wurde verschoben.
        </Typography>
        <Button variant="contained" onClick={() => navigate('/')}>Zur Startseite</Button>
      </Stack>
    </Box>
  );
}
