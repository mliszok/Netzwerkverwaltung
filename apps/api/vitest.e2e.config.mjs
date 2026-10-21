import config from './vitest.config.mjs';

// Eine eigene Auswahl verhindert, dass der API-Lauf zusätzlich Unit-Tests
// startet. Die Testdatenbank wird weiterhin über .env.test bereitgestellt.
export default {
  ...config,
  test: { ...config.test, include: ['test/**/*.e2e-spec.ts'] },
};
