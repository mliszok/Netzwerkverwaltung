import type { Config } from 'jest';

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
