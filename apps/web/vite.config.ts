import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

// PDF-Schriften und CMaps werden gemeinsam mit der Anwendung ausgeliefert.
// Kein CDN-Zugriff; auch Pläne ohne eingebettete Schrift bleiben lesbar.
function pdfAssets(): Plugin {
  const root = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
  const assets = new Map<string, Buffer>();
  // nginx liefert .mjs in älteren MIME-Tabellen als Binärdatei aus. Der
  // Module-Worker erhält deshalb eine .js-Adresse mit JavaScript-MIME-Typ.
  assets.set('pdfjs-assets/pdf.worker.min.js', readFileSync(join(root, 'build/pdf.worker.min.mjs')));
  for (const dir of ['cmaps', 'standard_fonts'])
    for (const file of readdirSync(join(root, dir)))
      assets.set(`pdfjs-assets/${dir}/${file}`, readFileSync(join(root, dir, file)));
  return {
    name: 'local-pdf-assets',
    buildStart() {
      for (const [fileName, source] of assets) this.emitFile({ type: 'asset', fileName, source });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0].replace(/^\//, '');
        const bytes = assets.get(path);
        if (!bytes) return next();
        res.setHeader('Content-Type', path.endsWith('.js') ? 'application/javascript' : 'application/octet-stream');
        res.end(bytes);
      });
    },
  };
}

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
  plugins: [react(), pdfAssets()],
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
