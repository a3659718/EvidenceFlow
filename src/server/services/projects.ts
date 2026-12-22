import 'server-only';

import type { Identity } from '@/server/auth/identity';
import {
  countArchivedProjects,
  createProject,
  getProject,
  listProjectsForUser,
  setProjectStatus,
  softDeleteProject,
  type ProjectListFilter,
} from '@/server/db/repositories/projects';
import { listCases } from '@/server/db/repositories/cases';
import { countEvidenceByStatus, listEvidence } from '@/server/db/repositories/evidence';
import type { WorkspaceSummary } from '@/server/db/repositories/workspaces';
import { recordAudit } from '@/server/audit';
import { AppError } from '@/server/errors';
import { requireProjectMember, requireProjectWriter, requireUnlocked, requireUser } from '@/server/guards';
import { getWorkspaceContext, type WorkspaceContext } from '@/server/services/workspace';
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
  workspace: WorkspaceContext['current'];
  projects: ProjectSummary[];
  /** Hidden from this list, so the page can offer to show them. */
  archivedCount: number;
  showingArchived: boolean;
}

export async function getProjectListView(options: {
  workspaceId?: string | undefined;
  status?: ProjectListFilter['status'];
} = {}): Promise<ProjectListView> {
  const identity = await requireUser();
  const context = await getWorkspaceContext(options.workspaceId);
  const scope = context.current?.id;
  const status = options.status ?? 'active';

  const [projects, archivedCount] = await Promise.all([
    listProjectsForUser(identity.userId, { workspaceId: scope, status }),
    countArchivedProjects(identity.userId, scope),
  ]);

  return {
    identity,
    workspaces: context.workspaces,
    workspace: context.current,
    projects,
    archivedCount,
    showingArchived: status === 'archived',
  };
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

/**
 * One section of a project.
 *
 * The cases list and the evidence list are their own routes rather than
 * sections of the overview, so that each can be a tab of its own and so the
 * sidebar's entries lead somewhere different from one another.
 */
export interface ProjectSectionView<T> {
  project: ProjectSummary;
  items: T[];
}

export async function getProjectCasesView(
  projectId: string,
): Promise<ProjectSectionView<CaseSummary>> {
  const access = await requireUnlocked(projectId);
  const [project, cases] = await Promise.all([
    getProject(access.identity.userId, projectId),
    listCases(access.identity.userId, projectId),
  ]);

  if (!project) throw new AppError('NOT_FOUND', 'Project not found.');

  return { project, items: cases };
}

export async function getProjectEvidenceView(
  projectId: string,
): Promise<ProjectSectionView<EvidenceSummary>> {
  const access = await requireUnlocked(projectId);
  const [project, evidence] = await Promise.all([
    getProject(access.identity.userId, projectId),
    listEvidence(access.identity.userId, projectId),
  ]);

  if (!project) throw new AppError('NOT_FOUND', 'Project not found.');

  return { project, items: evidence };
}

export interface ProjectShellView {
  project: ProjectSummary;
  role: ProjectSummary['role'];
  unlocked: boolean;
}

/**
 * The little the project shell needs: name, lock state, role and counts.
 *
 * Separate from `getProjectDetailView` because the layout renders on every
 * route under a project, including the ones that show no cases or evidence at
 * all. Loading a project's whole contents to draw a sidebar would make every
 * page pay for the overview page's query.
 */
export async function getProjectShellView(projectId: string): Promise<ProjectShellView> {
  const access = await requireProjectMember(projectId);
  const project = await getProject(access.identity.userId, projectId);

  if (!project) {
    throw new AppError('NOT_FOUND', 'Project not found.');
  }

  return { project, role: access.role, unlocked: access.unlocked };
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
