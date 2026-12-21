import 'server-only';

import { headers } from 'next/headers';

import { countRecentUnlockFailures, recordAudit } from '@/server/audit';
import * as lockRepo from '@/server/db/repositories/project-lock';
import { AppError } from '@/server/errors';
import { requireProjectMember, requireUnlocked } from '@/server/guards';
import {
  checkPasswordPolicy,
  hashPassword,
  needsRehash,
  verifyPassword,
} from '@/server/security/password';
import { createUnlockToken, hashClientAddress } from '@/server/security/tokens';
import { clearUnlockCookie, setUnlockCookie } from '@/server/security/unlock-cookie';
import {
  changeProjectPasswordSchema,
  removeProjectPasswordSchema,
  setProjectPasswordSchema,
  unlockProjectSchema,
  type ProjectLockState,
} from '@/shared/types/project-lock';

/**
 * The project password lock.
 *
 * The lock is a second factor over the account session, for the case where a
 * logged-in machine is left open or shared. It is not encryption: the contents
 * of a locked project are still readable to the database and to anyone holding
 * the service role, which is why docs/SECURITY.md describes it as a barrier to
 * casual access rather than confidentiality at rest.
 *
 * Enforcement lives in the database (migration 0015). This file is where the
 * password is checked, where attempts are rate limited and where every one of
 * those decisions is written to the audit log.
 */

/** Failed unlocks, per user per project, before the project stops answering. */
const FAILURE_LIMIT = 5;
const FAILURE_WINDOW_MINUTES = 15;

async function clientAddressHash(): Promise<string | null> {
  try {
    const headerList = await headers();
    const forwarded = headerList.get('x-forwarded-for');
    return hashClientAddress(forwarded?.split(',')[0]?.trim() ?? null);
  } catch {
    return null;
  }
}

async function clientUserAgent(): Promise<string | null> {
  try {
    const headerList = await headers();
    return headerList.get('user-agent')?.slice(0, 256) ?? null;
  } catch {
    return null;
  }
}

async function requireOwner(projectId: string) {
  const access = await requireProjectMember(projectId);

  if (access.role !== 'owner') {
    throw new AppError('FORBIDDEN', 'Only the project owner can change the password.');
  }

  return access;
}

async function configOrNotFound(userId: string, projectId: string) {
  const config = await lockRepo.readLockConfig(userId, projectId);

  if (!config) {
    throw new AppError('NOT_FOUND', 'Project not found.');
  }

  return config;
}

function invalidInput(issue: string | undefined): AppError {
  return new AppError('VALIDATION_FAILED', issue ?? 'failed');
}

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
// Setting, changing and removing the password
// ---------------------------------------------------------------------------

export async function setProjectPassword(projectId: string, input: unknown): Promise<void> {
  const access = await requireOwner(projectId);
  const parsed = setProjectPasswordSchema.safeParse(input);

  if (!parsed.success) {
    throw invalidInput(parsed.error.issues[0]?.message);
  }

  const config = await configOrNotFound(access.identity.userId, projectId);

  if (config.isLocked || (await lockRepo.hasPassword(projectId))) {
    throw new AppError('CONFLICT', 'This project already has a password.');
  }

  const problem = checkPasswordPolicy(parsed.data.password, { projectName: config.name });
  if (problem) {
    throw new AppError('VALIDATION_FAILED', problem);
  }

  await lockRepo.setPasswordAndLock(
    projectId,
    await hashPassword(parsed.data.password),
    access.identity.userId,
  );

  await recordAudit({
    workspaceId: config.workspaceId,
    projectId,
    actorId: access.identity.userId,
    action: 'project.password_set',
    targetType: 'project',
    targetId: projectId,
  });

  // The owner who just set it should not be shut out of their own project.
  await grantUnlock(projectId, access.identity.userId, config.unlockTtlMinutes);
}

export async function changeProjectPassword(projectId: string, input: unknown): Promise<void> {
  // Changing the password requires the project to be open already, so that a
  // found-unlocked machine cannot be used to take the project over.
  const access = await requireUnlocked(projectId);

  if (access.role !== 'owner') {
    throw new AppError('FORBIDDEN', 'Only the project owner can change the password.');
  }

  const parsed = changeProjectPasswordSchema.safeParse(input);
  if (!parsed.success) {
    throw invalidInput(parsed.error.issues[0]?.message);
  }

  const config = await configOrNotFound(access.identity.userId, projectId);
  const record = await lockRepo.readPasswordRecord(projectId);

  if (!record) {
    throw new AppError('CONFLICT', 'This project has no password to change.');
  }

  if (!(await verifyPassword(record.passwordHash, parsed.data.currentPassword))) {
    await registerFailure(projectId, access.identity.userId, config.workspaceId, 'change');
    throw new AppError('VALIDATION_FAILED', 'currentPasswordWrong');
  }

  const problem = checkPasswordPolicy(parsed.data.password, { projectName: config.name });
  if (problem) {
    throw new AppError('VALIDATION_FAILED', problem);
  }

  await lockRepo.replacePassword(
    projectId,
    await hashPassword(parsed.data.password),
    access.identity.userId,
  );

  await recordAudit({
    workspaceId: config.workspaceId,
    projectId,
    actorId: access.identity.userId,
    action: 'project.password_changed',
    targetType: 'project',
    targetId: projectId,
  });

  // replacePassword revoked every window, this one included; issue a fresh one
  // so the person who just rotated it is not locked out by their own change.
  await grantUnlock(projectId, access.identity.userId, config.unlockTtlMinutes);
}

export async function removeProjectPassword(projectId: string, input: unknown): Promise<void> {
  const access = await requireUnlocked(projectId);

  if (access.role !== 'owner') {
    throw new AppError('FORBIDDEN', 'Only the project owner can remove the password.');
  }

  const parsed = removeProjectPasswordSchema.safeParse(input);
  if (!parsed.success) {
    throw invalidInput(parsed.error.issues[0]?.message);
  }

  const config = await configOrNotFound(access.identity.userId, projectId);
  const record = await lockRepo.readPasswordRecord(projectId);

  if (!record) {
    throw new AppError('CONFLICT', 'This project has no password.');
  }

  if (!(await verifyPassword(record.passwordHash, parsed.data.currentPassword))) {
    await registerFailure(projectId, access.identity.userId, config.workspaceId, 'remove');
    throw new AppError('VALIDATION_FAILED', 'currentPasswordWrong');
  }

  await lockRepo.removePasswordAndUnlock(projectId);
  await clearUnlockCookie(projectId);

  await recordAudit({
    workspaceId: config.workspaceId,
    projectId,
    actorId: access.identity.userId,
    action: 'project.password_removed',
    targetType: 'project',
    targetId: projectId,
  });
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

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

async function grantUnlock(
  projectId: string,
  userId: string,
  ttlMinutes: number,
): Promise<void> {
  const { token, tokenHash } = createUnlockToken();

  await lockRepo.createUnlockSession({
    projectId,
    userId,
    tokenHash,
    ttlMinutes,
    ipHash: await clientAddressHash(),
    userAgent: await clientUserAgent(),
  });

  await setUnlockCookie(projectId, token, ttlMinutes);
}

/**
 * Records a wrong password.
 *
 * The audit entry is what the rate limiter counts, so this is not optional
 * bookkeeping: if the write fails the attempt must fail too, rather than
 * becoming a free guess.
 */
async function registerFailure(
  projectId: string,
  userId: string,
  workspaceId: string,
  context: 'unlock' | 'change' | 'remove',
): Promise<void> {
  await lockRepo.recordFailedAttempt(projectId);
  await recordAudit({
    workspaceId,
    projectId,
    actorId: userId,
    action: 'project.unlock_failed',
    targetType: 'project',
    targetId: projectId,
    meta: { context },
  });
}

async function assertNotRateLimited(
  projectId: string,
  userId: string,
  workspaceId: string,
): Promise<void> {
  const { failures, oldestAt } = await countRecentUnlockFailures(
    projectId,
    userId,
    FAILURE_WINDOW_MINUTES,
  );

  if (failures < FAILURE_LIMIT) return;

  await recordAudit({
    workspaceId,
    projectId,
    actorId: userId,
    action: 'project.unlock_blocked',
    targetType: 'project',
    targetId: projectId,
    meta: { failures },
  });

  const retryAfterMinutes = oldestAt
    ? Math.max(
        1,
        Math.ceil(
          (oldestAt.getTime() + FAILURE_WINDOW_MINUTES * 60_000 - Date.now()) / 60_000,
        ),
      )
    : FAILURE_WINDOW_MINUTES;

  throw new AppError('RATE_LIMITED', `unlockRateLimited:${retryAfterMinutes}`);
}

export const UNLOCK_FAILURE_LIMIT = FAILURE_LIMIT;
export const UNLOCK_FAILURE_WINDOW_MINUTES = FAILURE_WINDOW_MINUTES;
