import 'server-only';

import { recordAudit } from '@/server/audit';
import {
  getProject,
  setProjectStatus,
  softDeleteProject,
} from '@/server/db/repositories/projects';
import { AppError } from '@/server/errors';
import { requireUnlocked } from '@/server/guards';

/**
 * A project's lifecycle: archive, restore, delete.
 *
 * Separated from the read views because these are the only operations in the
 * product that destroy something, and the rules that protect them — owner
 * only, project unlocked, name typed back — deserve to be read together
 * rather than found among list queries.
 */

/**
 * Archiving, restoring and deleting.
 *
 * All three require the project to be **unlocked**, not merely visible. A
 * locked project whose owner left the machine open would otherwise be
 * destroyable by whoever found it — "I cannot read it but I can delete it" is
 * not a meaningful lock (docs/SECURITY.md §3.2).
 */
async function requireOwnerOfUnlocked(projectId: string) {
  const access = await requireUnlocked(projectId);

  if (access.role !== 'owner') {
    throw new AppError('FORBIDDEN', 'Only the project owner can do this.');
  }

  return access;
}

export async function archiveProject(projectId: string): Promise<void> {
  const access = await requireOwnerOfUnlocked(projectId);
  const project = await getProject(access.identity.userId, projectId);

  await setProjectStatus(access.identity.userId, projectId, 'archived');
  await recordAudit({
    workspaceId: project?.workspaceId ?? null,
    projectId,
    actorId: access.identity.userId,
    action: 'project.archived',
    targetType: 'project',
    targetId: projectId,
  });
}

export async function restoreProject(projectId: string): Promise<void> {
  const access = await requireOwnerOfUnlocked(projectId);
  const project = await getProject(access.identity.userId, projectId);

  await setProjectStatus(access.identity.userId, projectId, 'active');
  await recordAudit({
    workspaceId: project?.workspaceId ?? null,
    projectId,
    actorId: access.identity.userId,
    action: 'project.restored',
    targetType: 'project',
    targetId: projectId,
  });
}

/**
 * Soft-deletes a project after the owner types its name.
 *
 * The confirmation is checked on the server, not only in the dialog: a
 * client-side guard is a courtesy, and this is the one irreversible-looking
 * action in the product so far.
 */
export async function deleteProject(projectId: string, confirmation: string): Promise<void> {
  const access = await requireOwnerOfUnlocked(projectId);
  const project = await getProject(access.identity.userId, projectId);

  if (!project) {
    throw new AppError('NOT_FOUND', 'Project not found.');
  }

  if (confirmation.trim() !== project.name.trim()) {
    throw new AppError('VALIDATION_FAILED', 'confirmationMismatch');
  }

  await softDeleteProject(access.identity.userId, projectId);
  await recordAudit({
    workspaceId: project.workspaceId,
    projectId,
    actorId: access.identity.userId,
    action: 'project.deleted',
    targetType: 'project',
    targetId: projectId,
    meta: { retentionDays: 30 },
  });
}
