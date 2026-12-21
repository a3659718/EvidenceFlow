import 'server-only';

import { touchUnlockSession } from '@/server/db/repositories/project-lock';
import { hashUnlockToken } from '@/server/security/tokens';
import { readUnlockToken } from '@/server/security/unlock-cookie';

/**
 * Slides the idle window forward.
 *
 * Called from the guard on every request that opens an unlocked project, so
 * that idle_lock_minutes counts from the last time the project was actually
 * used rather than from the unlock. It lives here, not in the lock service,
 * because the guard needs it and the service imports the guard.
 *
 * A failure is swallowed: not recording activity makes the project lock
 * sooner, which is the harmless direction, and a page that already passed its
 * authorization check should not 500 over bookkeeping.
 */
export async function touchUnlockIfPresent(
  projectId: string,
  userId: string,
): Promise<void> {
  try {
    const token = await readUnlockToken(projectId);
    if (!token) return;

    await touchUnlockSession(projectId, userId, hashUnlockToken(token));
  } catch {
    // Intentionally ignored — see above.
  }
}
