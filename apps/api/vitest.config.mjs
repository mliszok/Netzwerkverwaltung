import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import swc from 'unplugin-swc';

const root = fileURLToPath(new URL('./', import.meta.url));

// SWC muss die Nest-/DTO-Metadaten erhalten. Die Typprüfung läuft separat
// über npm run typecheck, auch vor jedem regulären Unit- und API-Testlauf.
export default defineConfig({
  root,
  plugins: [swc.vite({
    tsconfigFile: fileURLToPath(new URL('./tsconfig.json', import.meta.url)),
    module: { type: 'es6' },
    jsc: {
      parser: { syntax: 'typescript', decorators: true },
      transform: { legacyDecorator: true, decoratorMetadata: true },
      target: 'es2021',
    },
  })],
  test: {
    globals: true,
    environment: 'node',
    clearMocks: true,
    include: ['src/**/*.spec.ts'],
    // API-Tests erben diese Einstellung: gemeinsam genutzte DB-Fixtures
    // dürfen sich nicht durch parallele Testdateien gegenseitig verändern.
    fileParallelism: false,
    maxWorkers: 1,
    // Bisherige Jest-Standardgrenzen erhalten. Einzelne aufwendige
    // API-Fixtures behalten ihre ausdrücklich angegebenen 60 Sekunden.
    testTimeout: 5000,
    hookTimeout: 5000,
    sequence: { hooks: 'list' },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts'],
    },
  },
});
