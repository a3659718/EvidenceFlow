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
   * Read here so that the one place allowed to touch process.env stays the one
   * place. Cookies carrying a credential are marked Secure everywhere but
   * development, where the app is served over plain http on localhost.
   */
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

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

  /**
   * Salt for the audit log's ip_hash. Optional, and when it is absent no
   * address is recorded at all: see hashClientAddress() for why an unsalted
   * hash of an IP address would be worse than storing nothing.
   */
  EF_AUDIT_IP_SALT: z.string().min(16).optional(),

  /**
   * Where uploaded evidence files are written by the local driver.
   *
   * Outside the repository and ignored by git: the one prohibition in the
   * brief that cannot be undone is committing real evidence to a public
   * repository (docs/SECURITY.md T15).
   */
  EF_LOCAL_FILES_DIR: z.string().min(1).default('.evidenceflow/files'),

  /**
   * Largest file accepted, in MiB. A limit is not a nicety: without one, a
   * single request decides how much memory and disk the server spends.
   */
  EF_MAX_UPLOAD_MB: z.coerce.number().int().positive().max(2048).default(100),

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
    NODE_ENV: process.env.NODE_ENV,
    EF_DATA_DRIVER: process.env.EF_DATA_DRIVER,
    EF_LOCAL_DATA_DIR: process.env.EF_LOCAL_DATA_DIR,
    EF_LOCAL_USER_EMAIL: process.env.EF_LOCAL_USER_EMAIL,
    EF_LOCAL_USER_NAME: process.env.EF_LOCAL_USER_NAME,
    EF_LOCAL_SEED: process.env.EF_LOCAL_SEED,
    EF_LOCAL_FILES_DIR: process.env.EF_LOCAL_FILES_DIR,
    EF_MAX_UPLOAD_MB: process.env.EF_MAX_UPLOAD_MB,
    EF_AUDIT_IP_SALT: process.env.EF_AUDIT_IP_SALT,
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

/** Whether cookies that carry a credential must be marked Secure. */
export function secureCookies(): boolean {
  return serverEnv().NODE_ENV === 'production';
}
