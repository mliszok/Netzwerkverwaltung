import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests', fullyParallel: false, workers: 1, retries: 0,
  timeout: 60000, expect: { timeout: 15000 },
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  globalSetup: './tests/setup.ts',
  use: { baseURL: 'http://127.0.0.1:4173', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: [
    { command: 'node ../api/dist/src/main.js', url: 'http://127.0.0.1:3301/api/health', timeout: 60000, reuseExistingServer: false, env: { API_PORT: '3301', WEB_ORIGIN: 'http://127.0.0.1:4173', NODE_ENV: 'test' } },
    { command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort', url: 'http://127.0.0.1:4173', timeout: 30000, reuseExistingServer: false, env: { API_PROXY_TARGET: 'http://127.0.0.1:3301' } },
  ],
});
