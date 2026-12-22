import 'server-only';

import { cache } from 'react';

import { getLocalDatabase } from '@/server/db/local-database';
import { serverEnv } from '@/server/env';
import { AppError } from '@/server/errors';

export interface Identity {
  userId: string;
  email: string;
  displayName: string;
  /**
   * True when the identity came from configuration rather than from a login.
   * The UI must say so: presenting a stand-in as a real session would
   * misrepresent what is built (docs/KNOWN_ISSUES.md K9).
   */
  isLocalStub: boolean;
}

/**
 * Who is making this request.
 *
 * Local driver: a single configured identity, created on first boot. There is
 * no sign-in, no password check and no session cookie — this is a development
 * stand-in so that the rest of the stack can be built and tested while
 * authentication (M2b) waits on a Supabase project.
 *
 * Supabase driver: reads the verified session. Not implemented yet, and it
 * fails loudly rather than falling back to the stand-in, so a misconfigured
 * cloud deployment cannot silently serve one shared identity to everyone.
 *
 * Wrapped in React's `cache`, so the layout, the shell and the page share one
 * lookup per request instead of repeating it. The cache is per request, not
 * global: one user's identity can never be served to another.
 */
export const getIdentity = cache(async function getIdentity(): Promise<Identity | null> {
  const env = serverEnv();

  if (env.EF_DATA_DRIVER !== 'local') {
    throw new AppError(
      'NOT_IMPLEMENTED',
      'Authentication is not implemented for the hosted driver yet (M2b).',
    );
  }

  const { db, userId } = await getLocalDatabase();

  const profile = await db.query<{ email: string; display_name: string | null }>(
    'select email, display_name from profiles where id = $1',
    [userId],
  );
  const row = profile.rows[0];

  if (!row) return null;

  return {
    userId,
    email: row.email,
    displayName: row.display_name ?? env.EF_LOCAL_USER_NAME,
    isLocalStub: true,
  };
});
