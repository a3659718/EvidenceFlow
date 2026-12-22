import 'server-only';

import { getProject } from '@/server/db/repositories/projects';
import { readStoredTabs, writeStoredTabs } from '@/server/db/repositories/workspace-tabs';
import { AppError } from '@/server/errors';
import { requireProjectMember } from '@/server/guards';
import {
  emptyTabState,
  workspaceTabsSchema,
  type WorkspaceTabState,
} from '@/shared/types/workspace-tab';

/**
 * Tab persistence.
 *
 * Two things make this more than a getter and a setter:
 *
 * 1. **Tab titles are project content.** "Case: loan repayment claim" names a
 *    case. While a project is locked, the server returns no tabs at all and
 *    tells the browser to discard its own copy — otherwise the lock would hide
 *    the case list while the tab strip read it out (docs/SECURITY.md T2).
 *
 * 2. **The stored blob is untrusted.** It round-trips through the browser and
 *    through a jsonb column, so it is validated on the way in *and* on the way
 *    out. An href that escaped the project would be a link destination the
 *    user never chose.
 */

/** What the shell hands the client on first render. */
export async function getTabState(projectId: string): Promise<WorkspaceTabState> {
  const access = await requireProjectMember(projectId);

  if (!access.unlocked) {
    return emptyTabState(true);
  }

  const stored = await readStoredTabs(access.identity.userId, projectId);
  if (!stored) return emptyTabState(false);

  const parsed = workspaceTabsSchema(projectId).safeParse({
    tabs: stored.tabs,
    activeTabId: stored.activeTabId,
  });

  if (!parsed.success) {
    // A row that no longer validates is dropped rather than repaired: a
    // half-trusted tab set is not worth restoring, and the user loses only
    // their tab arrangement.
    return emptyTabState(false);
  }

  return {
    tabs: parsed.data.tabs,
    activeTabId: parsed.data.activeTabId,
    updatedAt: stored.updatedAt,
    locked: false,
  };
}

export async function saveTabState(projectId: string, input: unknown): Promise<string> {
  const access = await requireProjectMember(projectId);

  if (!access.unlocked) {
    // Not an error the user needs to see: the client stops syncing when the
    // shell reports a locked project, and a request in flight at the moment of
    // locking must simply not land.
    throw new AppError('PROJECT_LOCKED', 'This project is locked.');
  }

  const parsed = workspaceTabsSchema(projectId).safeParse(input);
  if (!parsed.success) {
    throw new AppError('VALIDATION_FAILED', parsed.error.issues[0]?.message ?? 'failed');
  }

  const workspaceId = await workspaceIdOf(access.identity.userId, projectId);

  return writeStoredTabs(access.identity.userId, {
    projectId,
    workspaceId,
    tabs: parsed.data.tabs,
    activeTabId: parsed.data.activeTabId,
  });
}

async function workspaceIdOf(userId: string, projectId: string): Promise<string> {
  const project = await getProject(userId, projectId);

  if (!project) {
    throw new AppError('NOT_FOUND', 'Project not found.');
  }

  return project.workspaceId;
}
