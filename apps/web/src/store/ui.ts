import { create } from 'zustand';
import type { PaletteMode } from '@mui/material';

interface UiState {
  mode: PaletteMode;
  toggleMode: () => void;
}

const KEY = 'nv_mode';

/**
 * Startmodus: gespeicherte Wahl des Benutzers, sonst die Systemeinstellung
 * (`prefers-color-scheme`), sonst Dark. Die Systemeinstellung wird nur beim
 * ersten Start herangezogen – sobald der Benutzer umschaltet, gilt seine Wahl.
 */
function initialMode(): PaletteMode {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    // Storage blockiert – Systemeinstellung verwenden.
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return 'dark';
}

export const useUi = create<UiState>((set) => ({
  mode: initialMode(),
  toggleMode: () =>
    set((s) => {
      const mode = s.mode === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem(KEY, mode);
      } catch {
        // Storage blockiert – die Wahl gilt dann nur für die Sitzung.
      }
      return { mode };
    }),
}));
