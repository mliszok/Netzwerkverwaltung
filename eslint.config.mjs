// ESLint 9 Flat Config für das Monorepo.
// Zwei getrennte Blöcke: apps/api (Node/NestJS mit Decorators, keine React-Regeln)
// und apps/web (Browser/React mit react-hooks, jsx-a11y, react-refresh).
// Prettier übernimmt die Formatierung; eslint-config-prettier schaltet alle
// rein stilistischen ESLint-Regeln ab (muss als letztes stehen).
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactRefresh from 'eslint-plugin-react-refresh';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

/** Gemeinsame TypeScript-Regeln (pragmatisch: recommended + wenige Anpassungen). */
const sharedRules = {
  // `any` nur warnen – Altbestand schrittweise abbauen, nicht auf einen Schlag.
  '@typescript-eslint/no-explicit-any': 'warn',
  // Unbenutzte Bezeichner mit `_`-Präfix sind bewusst (z.B. destrukturierte Rest-Objekte).
  '@typescript-eslint/no-unused-vars': [
    'error',
    {
      argsIgnorePattern: '^_',
      varsIgnorePattern: '^_',
      caughtErrorsIgnorePattern: '^_',
      destructuredArrayIgnorePattern: '^_',
      ignoreRestSiblings: true,
    },
  ],
  // Leere Interfaces/Object-Types kommen bei DTO-Vererbung vor.
  '@typescript-eslint/no-empty-object-type': ['error', { allowInterfaces: 'with-single-extends' }],
};

export default tseslint.config(
  {
    // Globale Ignores (Build-Ausgaben, Abhängigkeiten, generierter Code).
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      'apps/api/generated/**',
      'apps/updater/**',
      'scripts/**',
      '*.config.{js,mjs,cjs,ts}',
      'apps/web/vite.config.ts',
    ],
  },

  // ---------------------------------------------------------------------------
  // Backend: apps/api (NestJS, CommonJS, Decorators, Jest-Tests)
  // ---------------------------------------------------------------------------
  {
    files: ['apps/api/**/*.ts'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.jest },
      parserOptions: {
        // Typinformationen für Regeln wie no-floating-promises (nur apps/api).
        projectService: {
          allowDefaultProject: ['apps/api/prisma.config.ts', 'apps/api/jest.config.ts'],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      ...sharedRules,
      // Vergessene `await`s sind im Backend eine häufige Fehlerquelle (verlorene
      // Fehler, Transaktionen ohne Ergebnis). Bewusst nicht erwartete Promises
      // mit `void` markieren.
      '@typescript-eslint/no-floating-promises': ['error', { ignoreVoid: true }],
      // NestJS: Parameter-Decorators/Konstruktor-Injektion nutzen leere Konstruktoren.
      '@typescript-eslint/no-extraneous-class': 'off',
      'no-empty-function': 'off',
      '@typescript-eslint/no-empty-function': 'off',
    },
  },

  // ---------------------------------------------------------------------------
  // Frontend: apps/web (React 18, Vite, Browser)
  // ---------------------------------------------------------------------------
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      jsxA11y.flatConfigs.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      ...sharedRules,
    },
  },

  // Prettier zuletzt: deaktiviert alle formatierungsbezogenen Regeln.
  prettier,
);
