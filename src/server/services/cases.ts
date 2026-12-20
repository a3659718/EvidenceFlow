import 'server-only';

import { createCase, getCase } from '@/server/db/repositories/cases';
import { listEvidence } from '@/server/db/repositories/evidence';
import { getProject } from '@/server/db/repositories/projects';
import { AppError } from '@/server/errors';
import { assertUuid, requireProjectWriter, requireUnlocked } from '@/server/guards';
import { caseCreateSchema, type CaseSummary } from '@/shared/types/case';
import type { EvidenceSummary } from '@/shared/types/evidence';
import type { ProjectSummary } from '@/shared/types/project';

export interface CaseDetailView {
  project: ProjectSummary;
  case: CaseSummary;
  evidence: EvidenceSummary[];
}

export async function getCaseDetailView(
  projectId: string,
  caseId: string,
): Promise<CaseDetailView> {
  const access = await requireUnlocked(projectId);

  assertUuid(caseId);

  const [project, caseRow] = await Promise.all([
    getProject(access.identity.userId, projectId),
    getCase(access.identity.userId, caseId),
  ]);

  // A case id from another project must not resolve just because the caller
  // can read this one.
  if (!project || !caseRow || caseRow.projectId !== projectId) {
    throw new AppError('NOT_FOUND', 'Case not found.');
  }

  const evidence = await listEvidence(access.identity.userId, projectId, { caseId });

  return { project, case: caseRow, evidence };
}

export async function createCaseInProject(input: unknown): Promise<string> {
  const parsed = caseCreateSchema.safeParse(input);

  if (!parsed.success) {
    throw new AppError('VALIDATION_FAILED', parsed.error.issues[0]?.message ?? 'Invalid input.');
  }

  const access = await requireProjectWriter(parsed.data.projectId);
  const project = await getProject(access.identity.userId, parsed.data.projectId);

  if (!project) {
    throw new AppError('NOT_FOUND', 'Project not found.');
  }

  return createCase(access.identity.userId, project.workspaceId, parsed.data);
}
