import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Box, Button, Typography } from '@mui/material';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';

interface Props { children: ReactNode }
interface State { error: Error | null }

/**
 * Fängt Render-Fehler der untergeordneten Komponenten ab und zeigt eine freundliche
 * Fehlerseite mit „Neu laden" statt eines leeren Bildschirms.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // eslint-disable-next-line no-console
    console.error('Unerwarteter Fehler:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <Box sx={{ height: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, p: 3, textAlign: 'center' }}>
        <ErrorOutlineIcon color="error" sx={{ fontSize: 56 }} />
        <Typography variant="h5">Es ist ein Fehler aufgetreten</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 480 }}>
          Die Ansicht konnte nicht angezeigt werden. Bitte laden Sie die Seite neu.
          Bleibt der Fehler bestehen, wenden Sie sich an die Administration.
        </Typography>
        <Typography variant="caption" color="text.disabled" sx={{ maxWidth: 480, wordBreak: 'break-word' }}>
          {this.state.error.message}
        </Typography>
        <Button variant="contained" onClick={() => window.location.reload()}>Neu laden</Button>
      </Box>
    );
  }
}
