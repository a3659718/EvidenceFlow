import 'server-only';

import { recordAudit } from '@/server/audit';
import * as lockRepo from '@/server/db/repositories/project-lock';
import { AppError } from '@/server/errors';
import { requireProjectMember } from '@/server/guards';
import { hashPassword, needsRehash, verifyPassword } from '@/server/security/password';
import { clearUnlockCookie } from '@/server/security/unlock-cookie';
import {
  assertNotRateLimited,
  configOrNotFound,
  grantUnlock,
  invalidInput,
  registerFailure,
} from '@/server/services/project-lock/internals';
import { unlockProjectSchema, type ProjectLockState } from '@/shared/types/project-lock';

/**
 * Using the lock: reading its state, opening it, and closing it again.
 */

// ---------------------------------------------------------------------------
// Reading the state
// ---------------------------------------------------------------------------

export async function getProjectLockState(projectId: string): Promise<ProjectLockState> {
  const access = await requireProjectMember(projectId);
  const config = await configOrNotFound(access.identity.userId, projectId);

  const session = access.unlocked
    ? await lockRepo.readUnlockSessionInfo(access.identity.userId, projectId)
    : null;

  return {
    projectId,
    isLocked: config.isLocked,
    unlocked: access.unlocked,
    canManage: access.role === 'owner',
    idleLockMinutes: config.idleLockMinutes,
    unlockTtlMinutes: config.unlockTtlMinutes,
    expiresAt: session?.expiresAt ?? null,
    idleDeadline: session?.idleDeadline ?? null,
  };
}

// ---------------------------------------------------------------------------
// Unlocking and locking
// ---------------------------------------------------------------------------

export async function unlockProject(projectId: string, input: unknown): Promise<void> {
  const access = await requireProjectMember(projectId);
  const parsed = unlockProjectSchema.safeParse(input);

  if (!parsed.success) {
    throw invalidInput(parsed.error.issues[0]?.message);
  }

  const config = await configOrNotFound(access.identity.userId, projectId);

  if (!config.isLocked) {
    // Nothing to unlock. Reported as a conflict rather than silently accepted,
    // so a stale form cannot look as though it unlocked something.
    throw new AppError('CONFLICT', 'This project is not locked.');
  }

  await assertNotRateLimited(projectId, access.identity.userId, config.workspaceId);

  const record = await lockRepo.readPasswordRecord(projectId);

  if (!record) {
    // is_locked without a password row: migration 0015 forbids it, so reaching
    // here means the data was changed outside the application.
    throw new AppError('CONFLICT', 'This project has no password set.');
  }

  if (record.lockedUntil && record.lockedUntil.getTime() > Date.now()) {
    throw new AppError('RATE_LIMITED', 'unlockTemporarilyBlocked');
  }

  if (!(await verifyPassword(record.passwordHash, parsed.data.password))) {
    await registerFailure(projectId, access.identity.userId, config.workspaceId, 'unlock');
    throw new AppError('VALIDATION_FAILED', 'passwordWrong');
  }

  // Parameters may have been raised since this hash was written.
  if (needsRehash(record.passwordHash)) {
    await lockRepo.upgradePasswordHash(projectId, await hashPassword(parsed.data.password));
  }

  await lockRepo.clearFailedAttempts(projectId);
  await grantUnlock(projectId, access.identity.userId, config.unlockTtlMinutes);

  await recordAudit({
    workspaceId: config.workspaceId,
    projectId,
    actorId: access.identity.userId,
    action: 'project.unlocked',
    targetType: 'project',
    targetId: projectId,
    meta: { ttlMinutes: config.unlockTtlMinutes },
  });
}

/**
 * Closes this user's own windows on a project.
 *
 * Only their own: one member locking a shared project for everyone else would
 * be a way to interrupt colleagues' work, not a safety feature.
 */
export async function lockProjectNow(projectId: string): Promise<void> {
  const access = await requireProjectMember(projectId);
  const config = await configOrNotFound(access.identity.userId, projectId);

  const revoked = await lockRepo.revokeUnlockSessions(
    projectId,
    'locked_by_user',
    access.identity.userId,
  );
  await clearUnlockCookie(projectId);

  await recordAudit({
    workspaceId: config.workspaceId,
    projectId,
    actorId: access.identity.userId,
    action: 'project.locked',
    targetType: 'project',
    targetId: projectId,
    meta: { revokedSessions: revoked },
  });
}
