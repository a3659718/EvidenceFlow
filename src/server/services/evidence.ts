import 'server-only';

import { readEvidenceDetail, type EvidenceDetail } from '@/server/db/repositories/evidence';
import { AppError } from '@/server/errors';
import { requireProjectMember, requireUnlocked } from '@/server/guards';
import { listAnnotationsFor, listCitationsFor } from '@/server/services/annotations';
import type { AnnotationSummary, CitationSummary } from '@/shared/types/annotation';

/**
 * One evidence record, with everything the document page needs.
 *
 * Assembled here rather than by the page, so the page never touches a
 * repository and the authorization order is stated once: the record must be
 * readable, and the project must be unlocked, before anything about it is
 * loaded.
 */
export interface EvidenceDocumentView {
  evidence: EvidenceDetail;
  annotations: AnnotationSummary[];
  citations: CitationSummary[];
  canWrite: boolean;
}

const WRITE_ROLES = new Set(['owner', 'editor', 'contributor']);

export async function getEvidenceDocumentView(
  projectId: string,
  evidenceId: string,
): Promise<EvidenceDocumentView> {
  // The project's guards run first, so a locked project answers 423 and the
  // reader is shown the unlock screen. Reading the evidence first would get
  // "not found" instead: RLS hides a locked project's rows entirely.
  const access = await requireProjectMember(projectId);
  await requireUnlocked(projectId);

  const detail = await readEvidenceDetail(access.identity.userId, evidenceId);

  // An id from another project is "not found" rather than "forbidden", so ids
  // cannot be probed for existence (docs/SECURITY.md T5).
  if (!detail || detail.projectId !== projectId) {
    throw new AppError('NOT_FOUND', 'Evidence not found.');
  }

  const [annotations, citations] = await Promise.all([
    listAnnotationsFor(projectId, evidenceId),
    listCitationsFor(projectId, evidenceId),
  ]);

  return {
    evidence: detail,
    annotations,
    citations,
    canWrite: WRITE_ROLES.has(access.role),
  };
}
