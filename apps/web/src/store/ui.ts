import { create } from 'zustand';
import type { PaletteMode } from '@mui/material';

interface UiState {
  mode: PaletteMode;
  toggleMode: () => void;
}

const stored = (localStorage.getItem('nv_mode') as PaletteMode) || 'dark';

export const useUi = create<UiState>((set) => ({
  mode: stored,
  toggleMode: () =>
    set((s) => {
      const mode = s.mode === 'dark' ? 'light' : 'dark';
      localStorage.setItem('nv_mode', mode);
      return { mode };
    }),
}));
