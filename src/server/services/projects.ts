import 'server-only';

import type { Identity } from '@/server/auth/identity';
import { createProject, getProject, listProjectsForUser } from '@/server/db/repositories/projects';
import { listCases } from '@/server/db/repositories/cases';
import { countEvidenceByStatus, listEvidence } from '@/server/db/repositories/evidence';
import { listWorkspacesForUser, type WorkspaceSummary } from '@/server/db/repositories/workspaces';
import { AppError } from '@/server/errors';
import { requireProjectMember, requireProjectWriter, requireUser } from '@/server/guards';
import type { CaseSummary } from '@/shared/types/case';
import type { EvidenceSummary } from '@/shared/types/evidence';
import { projectCreateSchema, type ProjectSummary } from '@/shared/types/project';

/**
 * Services compose a guard with the repositories behind it. Pages and server
 * actions call these and never a repository directly, so authorization cannot
 * be forgotten at a call site.
 */

export interface ProjectListView {
  identity: Identity;
  workspaces: WorkspaceSummary[];
  projects: ProjectSummary[];
}

export async function getProjectListView(workspaceId?: string): Promise<ProjectListView> {
  const identity = await requireUser();

  const [workspaces, projects] = await Promise.all([
    listWorkspacesForUser(identity.userId),
    listProjectsForUser(identity.userId, workspaceId),
  ]);

  return { identity, workspaces, projects };
}

export type ProjectDetailView =
  | { state: 'locked'; project: ProjectSummary }
  | {
      state: 'open';
      project: ProjectSummary;
      cases: CaseSummary[];
      evidence: EvidenceSummary[];
      processingCounts: Record<string, number>;
    };

/**
 * A locked project returns its metadata and nothing else. The contents are not
 * fetched and then hidden — they are never read, and the database would refuse
 * them even if this branch were wrong.
 */
export async function getProjectDetailView(projectId: string): Promise<ProjectDetailView> {
  const access = await requireProjectMember(projectId);
  const project = await getProject(access.identity.userId, projectId);

  if (!project) {
    throw new AppError('NOT_FOUND', 'Project not found.');
  }

  if (!access.unlocked) {
    return { state: 'locked', project };
  }

  const [cases, evidence, processingCounts] = await Promise.all([
    listCases(access.identity.userId, projectId),
    listEvidence(access.identity.userId, projectId),
    countEvidenceByStatus(access.identity.userId, projectId),
  ]);

  return { state: 'open', project, cases, evidence, processingCounts };
}

export async function createProjectForUser(input: unknown): Promise<string> {
  const identity = await requireUser();
  const parsed = projectCreateSchema.safeParse(input);

  if (!parsed.success) {
    throw new AppError('VALIDATION_FAILED', parsed.error.issues[0]?.message ?? 'Invalid input.');
  }

  return createProject(identity.userId, parsed.data);
}

/** Exported so the case service can reuse the same writer check. */
export async function requireWriterAccess(projectId: string) {
  return requireProjectWriter(projectId);
}
