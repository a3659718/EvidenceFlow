import 'server-only';

import { recordAudit } from '@/server/audit';
import * as lockRepo from '@/server/db/repositories/project-lock';
import { AppError } from '@/server/errors';
import { requireUnlocked } from '@/server/guards';
import { checkPasswordPolicy, hashPassword, verifyPassword } from '@/server/security/password';
import { clearUnlockCookie } from '@/server/security/unlock-cookie';
import {
  assertNotRateLimited,
  configOrNotFound,
  grantUnlock,
  invalidInput,
  registerFailure,
  requireOwner,
} from '@/server/services/project-lock/internals';
import {
  changeProjectPasswordSchema,
  removeProjectPasswordSchema,
  setProjectPasswordSchema,
} from '@/shared/types/project-lock';

/**
 * Setting, changing and removing a project password.
 *
 * Every path here needs the current password, so every path here is a way to
 * guess it — which is why they all go through the same rate limiter as the
 * unlock screen.
 */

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

  // Guessing the current password here is the same attack as guessing it on
  // the unlock screen, and the more valuable one: succeeding takes the project
  // over for good. The same limit applies.
  await assertNotRateLimited(projectId, access.identity.userId, config.workspaceId);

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

  // Removing the lock needs the current password too, so it is another way to
  // guess it (see changeProjectPassword).
  await assertNotRateLimited(projectId, access.identity.userId, config.workspaceId);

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
