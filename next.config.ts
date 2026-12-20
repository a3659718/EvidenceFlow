import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/shared/i18n/request.ts');

/**
 * Security headers.
 * CSP is intentionally strict; `wasm-unsafe-eval` is required by PDF.js (M7).
 * See docs/SECURITY.md §3.4.
 */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  /**
   * PGlite ships a WebAssembly build of PostgreSQL. Bundling it breaks the
   * asset paths it loads at runtime, so the local data driver keeps it external
   * (docs/ARCHITECTURE.md §3).
   */
  serverExternalPackages: ['@electric-sql/pglite', '@electric-sql/pglite-pgvector'],
  poweredByHeader: false,
  typedRoutes: true,
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
    ];
  },
};

export default withNextIntl(nextConfig);
