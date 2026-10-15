import { createTheme, type PaletteMode } from '@mui/material';
import { getContrastRatio } from '@mui/material/styles';

// ---------------------------------------------------------------------------
// Zentrale Statusfarben (ersetzen die bisher über die Seiten verstreuten Hex-
// Literale). Farben sind modusunabhängig; die Textfarbe darauf liefert
// `contrastText()`. Flächen (Port-Raster, Rack-Korpus …) sind modusabhängig und
// liegen in `theme.palette.surfaces`.
// ---------------------------------------------------------------------------

export const statusColors = {
  /** Patchfeld-Port: beidseitig verbunden / nur eine Seite / frei. */
  patchPort: { connected: '#2e7d32', half: '#e65100', free: '#616161' },
  /** Einbauten in der Rack-Ansicht (Rack-Geräte tragen ihre Kategoriefarbe). */
  rackItem: { switch: '#1565c0', patchpanel: '#ad7000', device: '#607d8b' },
  /** SNMP-Link-Status. */
  link: { up: '#2e7d32', down: '#c62828', unknown: '#616161' },
  /** Akzent für SFP-/Glasfaser-Ports. */
  sfp: '#f5a623',
  /** Kennzahlen im Dashboard. */
  kpi: { used: '#2e7d32', free: '#757575', error: '#c62828' },
  /** Topologie-Graph. */
  graph: { node: '#1976d2', lldp: '#29b6f6', manual: '#9e9e9e' },
  /** Standardfarbe für neue Rack-Gerätekategorien und Fallback ohne Kategorie. */
  defaultCategory: '#607d8b',
  /** Vorgabe für neue VLANs. */
  defaultVlan: '#1976d2',
} as const;

/** Modusabhängige Flächen. Im Light-Mode keine „dunklen Inseln" mehr. */
export interface SurfaceColors {
  /** Hintergrund des Port-Rasters (Switch/Patchfeld). */
  portGrid: string;
  /** Rack-Korpus in der Rack-Ansicht. */
  rackBody: string;
  /** Trennlinien der Höheneinheiten im Rack. */
  rackSlotBorder: string;
  /** Rahmen einer Port-Kachel. */
  portBorder: string;
  /** Hervorhebung eines Drop-Ziels. */
  dropHighlight: string;
}

export const surfaceColors = (mode: PaletteMode): SurfaceColors =>
  mode === 'dark'
    ? {
        portGrid: '#1b1f27',
        rackBody: '#11141a',
        rackSlotBorder: 'rgba(255,255,255,0.06)',
        portBorder: 'rgba(255,255,255,0.15)',
        dropHighlight: 'rgba(25,118,210,0.25)',
      }
    : {
        portGrid: '#e3e7ec',
        rackBody: '#cfd6dd',
        rackSlotBorder: 'rgba(0,0,0,0.10)',
        portBorder: 'rgba(0,0,0,0.20)',
        dropHighlight: 'rgba(25,118,210,0.18)',
      };

// Theme-Erweiterung: `theme.palette.surfaces` und `theme.palette.status` sind
// typsicher in `sx={(t) => …}` nutzbar.
declare module '@mui/material/styles' {
  interface Palette {
    surfaces: SurfaceColors;
    status: typeof statusColors;
  }
  interface PaletteOptions {
    surfaces?: SurfaceColors;
    status?: typeof statusColors;
  }
}

/** Erzeugt das MUI-Theme für Dark- bzw. Light-Mode. */
export const buildTheme = (mode: PaletteMode) =>
  createTheme({
    palette: {
      mode,
      // Auch auf den aufgehellten Dialogflächen im Dark Mode gut lesbar.
      primary: mode === 'dark'
        ? { main: '#90caf9', contrastText: '#0e1116' }
        : { main: '#1976d2' },
      secondary: { main: '#00897b' },
      ...(mode === 'dark'
        ? { background: { default: '#0e1116', paper: '#161b22' } }
        : { background: { default: '#f4f6f8', paper: '#ffffff' } }),
      surfaces: surfaceColors(mode),
      status: statusColors,
    },
    shape: { borderRadius: 8 },
    typography: {
      // Inter wird über @fontsource/inter (Import in main.tsx) mitgeliefert.
      fontFamily: 'Inter, Roboto, "Segoe UI", Arial, sans-serif',
      h5: { fontWeight: 600 },
      h6: { fontWeight: 600 },
    },
    components: {
      MuiAlert: { styleOverrides: { message: { minWidth: 0, overflowWrap: 'anywhere' } } },
      MuiCard: { defaultProps: { variant: 'outlined' } },
      MuiButton: { defaultProps: { disableElevation: true } },
      // Auf Touch-Geräten größere Trefferflächen für Icon-Buttons (≥ 40 px).
      MuiIconButton: {
        styleOverrides: {
          root: { '@media (pointer: coarse)': { padding: 12 } },
          sizeSmall: { '@media (pointer: coarse)': { padding: 8 } },
        },
      },
      MuiLink: { defaultProps: { underline: 'hover' } },
    },
  });

// Farbschema der Port-Status (entspricht der Spezifikation).
export const portStatusColor: Record<string, string> = {
  ACTIVE: '#2e7d32', // grün = aktiv
  FREE: '#616161', // grau = frei
  PATCHED: '#f9a825', // gelb = gepatcht, ohne Endgerät
  RESERVED: '#f9a825', // gelb = reserviert
  ERROR: '#c62828', // rot = Fehler
  UPLINK: '#1565c0', // blau = Trunk/Uplink
};

export const portStatusLabel: Record<string, string> = {
  ACTIVE: 'Aktiv',
  FREE: 'Frei',
  PATCHED: 'Gepatcht – ohne Endgerät',
  RESERVED: 'Reserviert',
  ERROR: 'Fehler',
  UPLINK: 'Trunk/Uplink',
};

// Farbschema und Beschriftung des Geräte-Lebenszyklus (Asset-Status).
export const deviceStatusColor: Record<string, string> = {
  SPARE: '#546e7a',
  PLANNED: '#1565c0', // blau = geplant/bestellt
  ACTIVE: '#2e7d32', // grün = im Betrieb
  MAINTENANCE: '#f9a825', // gelb = in Wartung
  DEFECTIVE: '#c62828', // rot = defekt
  REPLACED: '#6d4c41', // braun = ersetzt
  RETIRED: '#616161', // grau = ausgemustert
};

export const deviceStatusLabel: Record<string, string> = {
  SPARE: 'Reserve',
  PLANNED: 'Geplant',
  ACTIVE: 'Aktiv',
  MAINTENANCE: 'In Wartung',
  DEFECTIVE: 'Defekt',
  REPLACED: 'Ersetzt',
  RETIRED: 'Ausgemustert',
};

/**
 * Textfarbe mit ausreichendem Kontrast (WCAG AA, 4,5:1) auf einem farbigen
 * Hintergrund. Auf Gelb/Orange (z. B. „Reserviert", „In Wartung") ist weißer Text
 * nicht lesbar; dort wird automatisch dunkler Text verwendet. Unbekannte oder
 * ungültige Farbwerte fallen auf Weiß zurück.
 */
export function contrastText(bg: string | null | undefined): string {
  if (!bg) return '#fff';
  try {
    return getContrastRatio(bg, '#fff') >= 4.5 ? '#fff' : 'rgba(0, 0, 0, 0.87)';
  } catch {
    return '#fff';
  }
}
