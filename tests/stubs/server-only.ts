/**
 * `server-only` throws when imported outside a React Server Component, which
 * is exactly what it is for. Vitest runs the server modules directly in Node,
 * so it is aliased to this no-op; the real guard still applies to the build.
 */
export {};
