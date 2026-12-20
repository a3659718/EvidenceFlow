import next from 'eslint-config-next';
import tseslint from 'typescript-eslint';

/**
 * Module boundaries — see docs/ARCHITECTURE.md §3.
 *
 * These rules are what keeps the single-app layout from decaying into a ball of
 * mud, so that `src/modules/*` can later be extracted into packages mechanically.
 */
export default tseslint.config(
  {
    ignores: [
      '.next/**',
      'out/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      'node_modules/**',
      'next-env.d.ts',
    ],
  },

  ...next,

  // ---------------------------------------------------------------- global
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-console': ['error', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'smart'],
    },
  },

  // Raw document text must never be injected as HTML — docs/SECURITY.md T10.
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'react/no-danger': 'error',
    },
  },

  // Environment variables are read and validated in one place only.
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      'src/shared/env.ts',
      // Server-only counterpart: validated in one place, never client-imported.
      'src/server/env.ts',
      'src/shared/i18n/actions.ts',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'MemberExpression[object.name="process"][property.name="env"]',
          message:
            'Read environment variables through @/shared/env so they are validated and so secrets cannot leak into client bundles.',
        },
      ],
    },
  },

  // ------------------------------------------------------- module boundaries
  {
    files: ['src/modules/*/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/modules/*/*'],
              message:
                'Import another module through its public entry point (@/modules/<name>) only.',
            },
            {
              group: ['@/app', '@/app/*'],
              message: 'Modules must not import from the app layer.',
            },
          ],
        },
      ],
    },
  },

  // Database access belongs to the server layer and route handlers.
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/server/**', 'src/app/api/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/server/db', '@/server/db/*'],
              message:
                'Only src/server/** and src/app/api/** may touch the database client.',
            },
          ],
        },
      ],
    },
  },

  // Client components must not pull in server-only code.
  {
    files: ['src/shared/ui/**/*.{ts,tsx}', 'src/shared/providers/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/server', '@/server/*'],
              message:
                'UI components must not import server-only modules; pass data in as props or call a server action.',
            },
          ],
        },
      ],
    },
  },

  // ------------------------------------------------------------------ tests
  {
    files: ['tests/**/*.{ts,tsx}'],
    rules: {
      'no-console': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },

  // Config files run in Node and legitimately read the raw environment.
  {
    files: ['*.config.{ts,mts,mjs,js}', 'scripts/**/*.mjs'],
    rules: {
      'no-restricted-syntax': 'off',
      'no-console': 'off',
    },
  },
);
