import path from 'node:path';
import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const alias = {
  '@': path.resolve(dirname, 'src'),
  // See tests/stubs/server-only.ts.
  'server-only': path.resolve(dirname, 'tests/stubs/server-only.ts'),
};

/**
 * Two projects, because the suites need different runtimes: component tests
 * want jsdom, and the server suites boot a real PostgreSQL (PGlite) that needs
 * Node's filesystem and WebAssembly.
 */
export default defineConfig({
  test: {
    projects: [
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          name: 'unit',
          environment: 'jsdom',
          globals: true,
          setupFiles: ['./tests/setup.ts'],
          include: ['tests/unit/**/*.test.{ts,tsx}'],
        },
      },
      {
        resolve: {
          alias: {
            ...alias,
            // The server suites run outside a request, where next/headers
            // throws. See tests/stubs/next-headers.ts.
            'next/headers': path.resolve(dirname, 'tests/stubs/next-headers.ts'),
          },
        },
        test: {
          name: 'server',
          environment: 'node',
          globals: true,
          include: [
            'tests/integration/**/*.test.ts',
            'tests/security/**/*.test.ts',
          ],
          testTimeout: 120_000,
          hookTimeout: 180_000,
        },
      },
    ],
    coverage: {
      reporter: ['text', 'lcov'],
      include: ['src/**/*.{ts,tsx}'],
    },
  },
});
