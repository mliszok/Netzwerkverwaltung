import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // .env liegt im Monorepo-Root (zwei Ebenen ueber apps/web).
  envDir: '../../',
  server: {
    port: 5173,
  },
});
