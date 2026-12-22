import 'server-only';

import type { Identity } from '@/server/auth/identity';
import {
  readDashboardTotals,
  readProcessingBreakdown,
  type DashboardTotals,
} from '@/server/db/repositories/dashboard';
import { listProjectsForUser } from '@/server/db/repositories/projects';
import { requireUser } from '@/server/guards';
import { getWorkspaceContext, type WorkspaceContext } from '@/server/services/workspace';
import type { ProjectSummary } from '@/shared/types/project';

export interface DashboardView {
  identity: Identity;
  workspaces: WorkspaceContext['workspaces'];
  workspace: WorkspaceContext['current'];
  totals: DashboardTotals;
  processing: Record<string, number>;
  recentProjects: ProjectSummary[];
}

/**
 * The dashboard.
 *
 * Scoped to the current workspace rather than everything the user can see:
 * a number that silently spans several clients' matters is worse than no
 * number at all. The workspace switcher changes the scope, and the page says
 * which workspace the figures are for.
 */
export async function getDashboardView(workspaceId?: string): Promise<DashboardView> {
  const identity = await requireUser();
  const context = await getWorkspaceContext(workspaceId);
  const scope = context.current?.id ?? null;

  const [totals, processing, recentProjects] = await Promise.all([
    readDashboardTotals(identity.userId, scope),
    readProcessingBreakdown(identity.userId, scope),
    listProjectsForUser(identity.userId, {
      workspaceId: scope ?? undefined,
      status: 'active',
      limit: 5,
    }),
  ]);

  return {
    identity,
    workspaces: context.workspaces,
    workspace: context.current,
    totals,
    processing,
    recentProjects,
  };
}
