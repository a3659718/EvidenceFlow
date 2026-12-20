import 'server-only';

import { z } from 'zod';

/**
 * Server-only environment.
 *
 * Nothing here may be imported from a client component: the `server-only`
 * import makes that a build error rather than a silent leak. Public values
 * live in `@/shared/env` (docs/SECURITY.md T13).
 */
const serverEnvSchema = z.object({
  /**
   * Which database the server talks to.
   *
   * - `local`   — an in-process PostgreSQL (PGlite) in a local data directory.
   *               Real SQL, real migrations, real RLS; no account required.
   * - `supabase`— hosted PostgreSQL. Needs a project and keys (M2b).
   */
  EF_DATA_DRIVER: z.enum(['local', 'supabase']).default('local'),

  /** Where the local driver keeps its data directory. Never committed. */
  EF_LOCAL_DATA_DIR: z.string().min(1).default('.evidenceflow/pgdata'),

  /**
   * The identity the local driver answers with while authentication is not
   * implemented. This is a development stand-in, not a login: see
   * docs/KNOWN_ISSUES.md K9.
   */
  EF_LOCAL_USER_EMAIL: z.email().default('local@evidenceflow.test'),
  EF_LOCAL_USER_NAME: z.string().min(1).default('Local User'),

  /** Load the fictional example project on first boot of an empty database. */
  EF_LOCAL_SEED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  if (cached) return cached;

  const parsed = serverEnvSchema.safeParse({
    EF_DATA_DRIVER: process.env.EF_DATA_DRIVER,
    EF_LOCAL_DATA_DIR: process.env.EF_LOCAL_DATA_DIR,
    EF_LOCAL_USER_EMAIL: process.env.EF_LOCAL_USER_EMAIL,
    EF_LOCAL_USER_NAME: process.env.EF_LOCAL_USER_NAME,
    EF_LOCAL_SEED: process.env.EF_LOCAL_SEED,
  });

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid server environment variables — ${issues}`);
  }

  cached = parsed.data;
  return cached;
}
