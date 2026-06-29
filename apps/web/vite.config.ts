import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // .env liegt im Monorepo-Root (zwei Ebenen ueber apps/web).
  envDir: '../../',
  server: {
    port: 5173,
  },
  build: {
    rollupOptions: {
      output: {
        // Große Abhängigkeiten in eigene Chunks aufteilen (bessere Cache-Nutzung,
        // kleinerer Haupt-Bundle zusammen mit dem route-basierten Lazy-Loading).
        manualChunks: {
          mui: ['@mui/material', '@mui/icons-material', '@emotion/react', '@emotion/styled'],
          query: ['@tanstack/react-query', 'axios'],
          dnd: ['@dnd-kit/core', '@dnd-kit/utilities'],
          router: ['react-router-dom'],
        },
      },
    },
  },
});
