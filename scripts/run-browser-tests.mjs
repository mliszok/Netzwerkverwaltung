import { config } from 'dotenv';
import { spawnSync } from 'node:child_process';

// Never inherit the development database implicitly. An explicit override must
// also name a test database before any build, migration or fixture is started.
const test = config({ path: '.env.test', quiet: true, processEnv: {} }).parsed ?? {};
const env = { ...process.env, ...test, DATABASE_URL: process.env.TEST_DATABASE_URL || test.DATABASE_URL, NODE_ENV: 'test', VITE_API_URL: 'http://127.0.0.1:4173', NV_SECRET_KEY: 'browser-test-only-key-20261009-32', OIDC_ISSUER: '', OIDC_CLIENT_ID: '', OIDC_REDIRECT_URI: '' };
const target = new URL(env.DATABASE_URL ?? '');
if (!/^\/netzwerkverwaltung_test(?:_|$)/.test(target.pathname)) throw new Error('Browser tests require a dedicated netzwerkverwaltung_test database.');

const npm = process.env.npm_execpath;
if (!npm) throw new Error('Start with npm run test:browser from the repository root.');
function run(args, cwd = process.cwd(), environment = env) {
  const result = spawnSync(process.execPath, args, { cwd, env: environment, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
run([npm, 'run', 'db:generate']);
run(['../../node_modules/prisma/build/index.js', 'migrate', 'deploy'], process.cwd() + '/apps/api');
run([npm, 'run', 'build'], process.cwd(), { ...env, NODE_ENV: 'production' });
run(['../../node_modules/@playwright/test/cli.js', 'test', ...process.argv.slice(2)], process.cwd() + '/apps/web');
