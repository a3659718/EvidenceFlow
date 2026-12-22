import 'server-only';

/**
 * The project password lock.
 *
 * A second factor over the account session, for a machine left open or
 * shared. It is **not** encryption: a locked project's contents are still
 * readable to the database and to anyone holding the service role, which is
 * why docs/SECURITY.md calls it a barrier to casual access rather than
 * confidentiality at rest.
 *
 * Enforcement lives in the database (migration 0015). This layer checks the
 * password, limits the attempts, and writes every one of those decisions to
 * the audit log.
 *
 * Split by what the caller is doing: `password` manages the secret,
 * `unlock` uses it, `internals` holds what both need — including the single
 * rate limiter they share.
 */

export {
  setProjectPassword,
  changeProjectPassword,
  removeProjectPassword,
} from '@/server/services/project-lock/password';

export {
  getProjectLockState,
  unlockProject,
  lockProjectNow,
} from '@/server/services/project-lock/unlock';

export {
  UNLOCK_FAILURE_LIMIT,
  UNLOCK_FAILURE_WINDOW_MINUTES,
} from '@/server/services/project-lock/internals';
