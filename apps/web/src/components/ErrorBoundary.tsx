import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, Stack, Typography } from '@mui/material';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';
import HomeIcon from '@mui/icons-material/Home';
import RefreshIcon from '@mui/icons-material/Refresh';

interface Props {
  children: ReactNode;
  /** Ziel der „Zurück"-Schaltfläche (Standard: Dashboard). */
  homeTo?: string;
  homeLabel?: string;
}
interface State {
  error: Error | null;
}

/**
 * Fängt Render-Fehler der untergeordneten Komponenten ab und zeigt eine freundliche
 * Fehlerseite mit „Zurück zum Dashboard" und „Neu laden" statt eines leeren
 * Bildschirms. App.tsx setzt `key={location.pathname}`, sodass jede Navigation
 * den Fehlerzustand zurücksetzt.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unerwarteter Fehler:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    const { homeTo = '/', homeLabel = 'Zurück zum Dashboard' } = this.props;
    return (
      <Box
        role="alert"
        sx={{
          minHeight: '50vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 2,
          p: 3,
          textAlign: 'center',
        }}
      >
        <ErrorOutlineIcon color="error" sx={{ fontSize: 56 }} />
        <Typography variant="h5">Es ist ein Fehler aufgetreten</Typography>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
            maxWidth: 480,
          }}
        >
          Die Ansicht konnte nicht angezeigt werden. Sie können zum Dashboard zurückkehren oder die Seite neu laden.
          Bleibt der Fehler bestehen, wenden Sie sich an die Administration.
        </Typography>
        <Typography
          variant="caption"
          sx={{
            color: 'text.disabled',
            maxWidth: 480,
            wordBreak: 'break-word',
          }}
        >
          {this.state.error.message}
        </Typography>
        <Stack
          direction="row"
          spacing={1}
          useFlexGap
          sx={{
            flexWrap: 'wrap',
            justifyContent: 'center',
          }}
        >
          <Button
            variant="contained"
            startIcon={<HomeIcon />}
            component={RouterLink}
            to={homeTo}
            onClick={() => this.setState({ error: null })}
          >
            {homeLabel}
          </Button>
          <Button variant="outlined" startIcon={<RefreshIcon />} onClick={() => window.location.reload()}>
            Neu laden
          </Button>
        </Stack>
      </Box>
    );
  }
}
