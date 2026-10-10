import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Ordnet ein Modul einem gemeinsamen Chunk zu.
 *
 * Seit Vite 8 (Rolldown) nimmt `manualChunks` nur noch eine Funktion, keine
 * Zuordnungstabelle mehr. Modul-IDs kommen unter Windows teils mit
 * Backslashes, deshalb wird vorher vereinheitlicht.
 */
function chunkFor(id: string): string | undefined {
  const marker = 'node_modules/';
  const normalized = id.split('\\').join('/');
  const at = normalized.lastIndexOf(marker);
  if (at < 0) return undefined;
  const paket = normalized.slice(at + marker.length);
  if (paket.startsWith('@mui/') || paket.startsWith('@emotion/')) return 'mui';
  if (paket.startsWith('@tanstack/react-query') || paket.startsWith('axios/')) return 'query';
  if (paket.startsWith('@dnd-kit/')) return 'dnd';
  if (paket.startsWith('react-router')) return 'router';
  return undefined;
}

export default defineConfig({
  plugins: [react()],
  // .env liegt im Monorepo-Root (zwei Ebenen ueber apps/web).
  envDir: '../../',
  resolve: {
    // Genau eine React-Kopie im Bundle erzwingen.
    //
    // Im Monorepo liegt React 19 unter apps/web/node_modules, im Wurzel-
    // node_modules aber zusaetzlich ein aelteres React – mitgebracht von den
    // Abhaengigkeiten der Prisma-CLI. Pakete, die npm nach oben gehoben hat
    // (z. B. @dnd-kit), loesen `react` von dort auf und ziehen die zweite
    // Kopie ins Bundle. Die Anwendung startet dann gar nicht mehr
    // ("Cannot read properties of null (reading 'useEffect')").
    dedupe: ['react', 'react-dom'],
  },
  server: {
    port: 5173,
    proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://localhost:3000' },
  },
  preview: { proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://localhost:3000' } },
  build: {
    rollupOptions: {
      output: {
        // Große Abhängigkeiten in eigene Chunks aufteilen (bessere Cache-Nutzung,
        // kleinerer Haupt-Bundle zusammen mit dem route-basierten Lazy-Loading).
        manualChunks: chunkFor,
      },
    },
  },
});
