import 'server-only';

import { getIdentity, type Identity } from '@/server/auth/identity';
import { withUser } from '@/server/db';
import { AppError } from '@/server/errors';
import { touchUnlockIfPresent } from '@/server/security/unlock-session';

/**
 * Request guards.
 *
 * These run in order — identity, then membership, then the project lock — and
 * every data-reading entry point starts with one of them. They are a second
 * line rather than the only one: RLS enforces the same rules inside the
 * database, so a missing guard costs a clear error message, not a data leak
 * (docs/ARCHITECTURE.md §5).
 */

export type ProjectRole = 'owner' | 'editor' | 'contributor' | 'viewer';

const WRITE_ROLES: ReadonlySet<string> = new Set(['owner', 'editor', 'contributor']);

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * An id from the URL is untrusted input. Checking the shape here keeps a
 * malformed value from reaching PostgreSQL, where the cast would fail and
 * surface a database error instead of a plain "not found".
 */
export function assertUuid(value: string): void {
  if (!UUID.test(value)) {
    throw new AppError('NOT_FOUND', 'Not found.');
  }
}

export interface ProjectAccess {
  identity: Identity;
  projectId: string;
  role: ProjectRole;
  /** Whether this project asks for a password at all. */
  isLocked: boolean;
  /** False when the project is password-locked and this user has not unlocked it. */
  unlocked: boolean;
}

export async function requireUser(): Promise<Identity> {
  const identity = await getIdentity();

  if (!identity) {
    throw new AppError('UNAUTHENTICATED', 'Sign in to continue.');
  }

  return identity;
}

/**
 * Resolves the caller's role in a project.
 *
 * A project the caller cannot read is reported as NOT_FOUND rather than
 * FORBIDDEN, so that project ids cannot be probed for existence
 * (docs/SECURITY.md T5).
 *
 * Deliberately **not** memoized per request, even though the shell, the tab
 * state and the page each call it. Unlocking a project sets its cookie partway
 * through a server action and then re-renders in the same request: a cached
 * answer from before the cookie existed would report the project as still
 * locked, and the shell would stay shut until a reload. An authorization check
 * whose answer can change mid-request is not a candidate for caching.
 */
export async function requireProjectMember(projectId: string): Promise<ProjectAccess> {
  assertUuid(projectId);
  const identity = await requireUser();

  const access = await withUser(identity.userId, async (db) =>
    db.maybeOne<{ role: ProjectRole | null; is_locked: boolean; unlocked: boolean }>(
      `select app.project_role($1) as role,
              app.is_project_unlocked($1) as unlocked,
              coalesce((select p.is_locked from projects p where p.id = $1), false) as is_locked`,
      [projectId],
    ),
  );

  if (!access?.role) {
    throw new AppError('NOT_FOUND', 'Project not found.');
  }

  // Reaching a project at all counts as using it, so the idle countdown
  // restarts here rather than in requireUnlocked: the project page resolves
  // membership and branches on `unlocked` itself, and a read that never calls
  // requireUnlocked would otherwise let the window close under an active user.
  if (access.is_locked && access.unlocked) {
    await touchUnlockIfPresent(projectId, identity.userId);
  }

  return {
    identity,
    projectId,
    role: access.role,
    isLocked: access.is_locked,
    unlocked: access.unlocked,
  };
}

/** Membership plus a live unlock session. Required before reading any content. */
export async function requireUnlocked(projectId: string): Promise<ProjectAccess> {
  const access = await requireProjectMember(projectId);

  if (!access.unlocked) {
    throw new AppError('PROJECT_LOCKED', 'This project is locked.');
  }

  return access;
}

/** Unlocked, and a role that may change things. */
export async function requireProjectWriter(projectId: string): Promise<ProjectAccess> {
  const access = await requireUnlocked(projectId);

  if (!WRITE_ROLES.has(access.role)) {
    throw new AppError('FORBIDDEN', 'You have read-only access to this project.');
  }

  return access;
}

export async function requireWorkspaceMember(
  workspaceId: string,
  minRole: 'viewer' | 'member' | 'admin' | 'owner' = 'viewer',
): Promise<Identity> {
  assertUuid(workspaceId);
  const identity = await requireUser();

  const row = await withUser(identity.userId, async (db) =>
    db.maybeOne<{ ok: boolean }>('select app.is_ws_member($1, $2) as ok', [
      workspaceId,
      minRole,
    ]),
  );

  if (!row?.ok) {
    throw new AppError('NOT_FOUND', 'Workspace not found.');
  }

  return identity;
}
