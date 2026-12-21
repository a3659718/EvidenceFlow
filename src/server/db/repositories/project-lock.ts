import 'server-only';

import { withService, withServiceTransaction, withUser } from '@/server/db';

/**
 * The project lock's storage.
 *
 * project_passwords has row-level security on and no policy at all, so every
 * read here goes through the service role. That is the point of the table: a
 * policy mistake anywhere else cannot reach a password hash, because there is
 * no policy to get wrong (migration 0012).
 *
 * Nothing in this file authorizes anything. Callers reach it only through
 * src/server/services/project-lock.ts, which runs the guards first.
 */

export interface ProjectLockConfig {
  workspaceId: string;
  name: string;
  isLocked: boolean;
  idleLockMinutes: number;
  unlockTtlMinutes: number;
}

export async function readLockConfig(
  userId: string,
  projectId: string,
): Promise<ProjectLockConfig | null> {
  // Read as the user: the project's own row is readable to members, so this
  // needs no elevation.
  return withUser(userId, async (db) => {
    const row = await db.maybeOne<{
      workspace_id: string;
      name: string;
      is_locked: boolean;
      idle_lock_minutes: number;
      unlock_ttl_minutes: number;
    }>(
      `select workspace_id, name, is_locked, idle_lock_minutes, unlock_ttl_minutes
         from projects
        where id = $1 and deleted_at is null`,
      [projectId],
    );

    if (!row) return null;

    return {
      workspaceId: row.workspace_id,
      name: row.name,
      isLocked: row.is_locked,
      idleLockMinutes: row.idle_lock_minutes,
      unlockTtlMinutes: row.unlock_ttl_minutes,
    };
  });
}

export interface PasswordRecord {
  passwordHash: string;
  lockedUntil: Date | null;
}

/** The stored hash. Never returned to a client, never logged. */
export async function readPasswordRecord(projectId: string): Promise<PasswordRecord | null> {
  return withService(async (db) => {
    const row = await db.maybeOne<{ password_hash: string; locked_until: Date | null }>(
      'select password_hash, locked_until from project_passwords where project_id = $1',
      [projectId],
    );

    return row ? { passwordHash: row.password_hash, lockedUntil: row.locked_until } : null;
  });
}

export async function hasPassword(projectId: string): Promise<boolean> {
  const row = await withService(async (db) =>
    db.maybeOne<{ exists: boolean }>(
      'select true as exists from project_passwords where project_id = $1',
      [projectId],
    ),
  );

  return row !== null;
}

/**
 * Stores the first password for a project and locks it, in one transaction.
 *
 * The order matters and the transaction is what makes it safe: the deferred
 * constraint trigger from migration 0015 refuses a locked project with no
 * password, so a half-applied change cannot leave a project nobody can open.
 */
export async function setPasswordAndLock(
  projectId: string,
  passwordHash: string,
  setBy: string,
): Promise<void> {
  await withServiceTransaction(async (db) => {
    await db.query(
      `insert into project_passwords (project_id, password_hash, set_by)
       values ($1, $2, $3)`,
      [projectId, passwordHash, setBy],
    );
    await db.query('update projects set is_locked = true where id = $1', [projectId]);
  });
}

/** Replaces the hash and revokes every open window in the same transaction. */
export async function replacePassword(
  projectId: string,
  passwordHash: string,
  setBy: string,
): Promise<void> {
  await withServiceTransaction(async (db) => {
    await db.query(
      `update project_passwords
          set password_hash = $2,
              set_by = $3,
              rotated_at = now(),
              failed_attempts = 0,
              locked_until = null
        where project_id = $1`,
      [projectId, passwordHash, setBy],
    );
    // Whoever knew the old password should not keep an open window.
    await db.query('select app.revoke_unlock_sessions($1, $2)', [
      projectId,
      'password_changed',
    ]);
  });
}

/** Unlocks the project for good: the flag goes first, then the hash. */
export async function removePasswordAndUnlock(projectId: string): Promise<void> {
  await withServiceTransaction(async (db) => {
    await db.query('update projects set is_locked = false where id = $1', [projectId]);
    await db.query('delete from project_passwords where project_id = $1', [projectId]);
    await db.query('select app.revoke_unlock_sessions($1, $2)', [
      projectId,
      'password_removed',
    ]);
  });
}

export async function recordFailedAttempt(projectId: string): Promise<void> {
  await withService(async (db) => {
    await db.query(
      `update project_passwords
          set failed_attempts = failed_attempts + 1
        where project_id = $1`,
      [projectId],
    );
  });
}

export async function clearFailedAttempts(projectId: string): Promise<void> {
  await withService(async (db) => {
    await db.query(
      `update project_passwords
          set failed_attempts = 0, locked_until = null
        where project_id = $1`,
      [projectId],
    );
  });
}

export async function upgradePasswordHash(
  projectId: string,
  passwordHash: string,
): Promise<void> {
  await withService(async (db) => {
    await db.query(
      'update project_passwords set password_hash = $2 where project_id = $1',
      [projectId, passwordHash],
    );
  });
}

export async function createUnlockSession(input: {
  projectId: string;
  userId: string;
  tokenHash: string;
  ttlMinutes: number;
  ipHash: string | null;
  userAgent: string | null;
}): Promise<void> {
  await withService(async (db) => {
    await db.query(
      `insert into project_unlock_sessions
         (project_id, user_id, token_hash, ip_hash, user_agent, expires_at)
       values ($1, $2, $3, $4, $5, now() + make_interval(mins => $6))`,
      [
        input.projectId,
        input.userId,
        input.tokenHash,
        input.ipHash,
        input.userAgent,
        input.ttlMinutes,
      ],
    );
  });
}

export async function revokeUnlockSessions(
  projectId: string,
  reason: string,
  userId?: string,
): Promise<number> {
  const row = await withService(async (db) =>
    db.maybeOne<{ revoke_unlock_sessions: number }>(
      'select app.revoke_unlock_sessions($1, $2, $3) as revoke_unlock_sessions',
      [projectId, reason, userId ?? null],
    ),
  );

  return row?.revoke_unlock_sessions ?? 0;
}

/**
 * Marks a presented session as used, which is what makes the idle window slide.
 *
 * Matched by token hash, so a request can only ever touch the session it is
 * actually holding.
 */
export async function touchUnlockSession(
  projectId: string,
  userId: string,
  tokenHash: string,
): Promise<void> {
  await withService(async (db) => {
    await db.query(
      `update project_unlock_sessions
          set last_active_at = now()
        where project_id = $1
          and user_id = $2
          and token_hash = $3
          and revoked_at is null
          and expires_at > now()`,
      [projectId, userId, tokenHash],
    );
  });
}

export interface UnlockSessionInfo {
  expiresAt: string;
  idleDeadline: string;
}

/**
 * The remaining life of this user's unlock, for the UI.
 *
 * Read as the user: 0012 grants them select on their own rows, with token_hash
 * withheld.
 */
export async function readUnlockSessionInfo(
  userId: string,
  projectId: string,
): Promise<UnlockSessionInfo | null> {
  return withUser(userId, async (db) => {
    const row = await db.maybeOne<{ expires_at: string; idle_deadline: string }>(
      `select to_char(s.expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as expires_at,
              to_char(
                (s.last_active_at + make_interval(mins => p.idle_lock_minutes))
                  at time zone 'UTC',
                'YYYY-MM-DD"T"HH24:MI:SS"Z"'
              ) as idle_deadline
         from project_unlock_sessions s
         join projects p on p.id = s.project_id
        where s.project_id = $1
          and s.user_id = $2
          and s.revoked_at is null
          and s.expires_at > now()
        order by s.last_active_at desc
        limit 1`,
      [projectId, userId],
    );

    return row ? { expiresAt: row.expires_at, idleDeadline: row.idle_deadline } : null;
  });
}
