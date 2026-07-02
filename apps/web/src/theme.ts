import { createTheme, type PaletteMode } from '@mui/material';

/** Erzeugt das MUI-Theme für Dark- bzw. Light-Mode. */
export const buildTheme = (mode: PaletteMode) =>
  createTheme({
    palette: {
      mode,
      primary: { main: '#1976d2' },
      secondary: { main: '#7c4dff' },
      ...(mode === 'dark'
        ? { background: { default: '#0e1116', paper: '#161b22' } }
        : { background: { default: '#f4f6f8', paper: '#ffffff' } }),
    },
    shape: { borderRadius: 10 },
    typography: {
      fontFamily: 'Inter, Roboto, "Segoe UI", Arial, sans-serif',
      h5: { fontWeight: 600 },
      h6: { fontWeight: 600 },
    },
    components: {
      MuiCard: { defaultProps: { variant: 'outlined' } },
      MuiButton: { defaultProps: { disableElevation: true } },
    },
  });

// Farbschema der Port-Status (entspricht der Spezifikation).
export const portStatusColor: Record<string, string> = {
  ACTIVE: '#2e7d32', // grün = aktiv
  FREE: '#757575', // grau = frei
  RESERVED: '#f9a825', // gelb = reserviert
  ERROR: '#c62828', // rot = Fehler
  UPLINK: '#1565c0', // blau = Trunk/Uplink
};

export const portStatusLabel: Record<string, string> = {
  ACTIVE: 'Aktiv',
  FREE: 'Frei',
  RESERVED: 'Reserviert',
  ERROR: 'Fehler',
  UPLINK: 'Trunk/Uplink',
};

// Farbschema und Beschriftung des Geräte-Lebenszyklus (Asset-Status).
export const deviceStatusColor: Record<string, string> = {
  PLANNED: '#1565c0', // blau = geplant/bestellt
  ACTIVE: '#2e7d32', // grün = im Betrieb
  MAINTENANCE: '#f9a825', // gelb = in Wartung
  DEFECTIVE: '#c62828', // rot = defekt
  REPLACED: '#6d4c41', // braun = ersetzt
  RETIRED: '#757575', // grau = ausgemustert
};

export const deviceStatusLabel: Record<string, string> = {
  PLANNED: 'Geplant',
  ACTIVE: 'Aktiv',
  MAINTENANCE: 'In Wartung',
  DEFECTIVE: 'Defekt',
  REPLACED: 'Ersetzt',
  RETIRED: 'Ausgemustert',
};
