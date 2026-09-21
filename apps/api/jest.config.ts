import type { Config } from 'jest';

// Gestartet werden beide Jest-Laeufe ueber 'node --experimental-vm-modules'
// (siehe package.json). NestJS 12 liefert reines ESM aus; ohne das Flag bricht
// Jest beim Laden von @nestjs/common ab ("Must use import to load ES Module").
// Die Anwendung selbst laeuft unveraendert als CommonJS, Node laedt das ESM
// dort ueber require(esm) - das setzt Node >= 22.12 voraus, wir fordern 24.
//
// Unit-Tests (ohne Datenbank): src/**/*.spec.ts. Die e2e-Tests laufen separat
// ueber test/jest-e2e.json (npm run test:e2e) und brauchen eine Test-Datenbank.
const config: Config = {
  rootDir: '.',
  testEnvironment: 'node',
  moduleFileExtensions: ['ts', 'js', 'json'],
  testMatch: ['<rootDir>/src/**/*.spec.ts'],
  transform: {
    '^.+\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }],
  },
  clearMocks: true,
};

export default config;
