import 'server-only';

import { headers } from 'next/headers';

import { countRecentUnlockFailures, recordAudit } from '@/server/audit';
import * as lockRepo from '@/server/db/repositories/project-lock';
import { AppError } from '@/server/errors';
import { requireProjectMember } from '@/server/guards';
import { createUnlockToken, hashClientAddress } from '@/server/security/tokens';
import { setUnlockCookie } from '@/server/security/unlock-cookie';

/**
 * Shared machinery for the project lock.
 *
 * The two halves of the feature — managing the password and using it — both
 * need the same ownership check, the same rate limiter and the same way to
 * issue an unlock. Keeping them here means there is one rate limiter rather
 * than one per entry point, which is the only way the limit can actually hold.
 */

/**
 * Failed password attempts, per user per project, before the project stops
 * answering. Counted across every form that checks a password — unlocking,
 * changing and removing — because they are all the same guess.
 */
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

export async function requireOwner(projectId: string) {
  const access = await requireProjectMember(projectId);

  if (access.role !== 'owner') {
    throw new AppError('FORBIDDEN', 'Only the project owner can change the password.');
  }

  return access;
}

export async function configOrNotFound(userId: string, projectId: string) {
  const config = await lockRepo.readLockConfig(userId, projectId);

  if (!config) {
    throw new AppError('NOT_FOUND', 'Project not found.');
  }

  return config;
}

export function invalidInput(issue: string | undefined): AppError {
  return new AppError('VALIDATION_FAILED', issue ?? 'failed');
}

export async function grantUnlock(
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
export async function registerFailure(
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

export async function assertNotRateLimited(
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
