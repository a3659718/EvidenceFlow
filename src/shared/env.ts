import { z } from 'zod';

/**
 * Environment validation.
 *
 * Only `NEXT_PUBLIC_*` variables may be referenced from client code. Secrets are
 * validated in a separate server-only schema (added in M2, when the first
 * server-side integration lands).
 *
 * `process.env.X` must be written out in full rather than looked up
 * dynamically — Next.js inlines public variables at build time by literal match.
 */
const publicEnvSchema = z.object({
  NEXT_PUBLIC_APP_MODE: z.enum(['cloud', 'demo', 'selfhost']).default('cloud'),
  NEXT_PUBLIC_SITE_URL: z.url().default('http://localhost:3000'),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

function readPublicEnv(): PublicEnv {
  const parsed = publicEnvSchema.safeParse({
    NEXT_PUBLIC_APP_MODE: process.env.NEXT_PUBLIC_APP_MODE,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  });

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid public environment variables — ${issues}`);
  }

  return parsed.data;
}

export const publicEnv: PublicEnv = readPublicEnv();

export const isDemoMode = publicEnv.NEXT_PUBLIC_APP_MODE === 'demo';
export const isSelfHosted = publicEnv.NEXT_PUBLIC_APP_MODE === 'selfhost';
