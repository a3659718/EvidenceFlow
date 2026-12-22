import 'server-only';

import { recordAudit } from '@/server/audit';
import * as repo from '@/server/db/repositories/annotations';
import { readEvidenceDetail } from '@/server/db/repositories/evidence';
import { AppError } from '@/server/errors';
import { requireProjectWriter, requireUnlocked } from '@/server/guards';
import {
  citationLabel,
  createAnnotationSchema,
  createCitationSchema,
  type AnnotationSummary,
  type CitationSummary,
} from '@/shared/types/annotation';

/**
 * Highlighting a document, and citing what was highlighted.
 *
 * The quote on a citation is copied from the stored highlight, not from
 * whatever the caller sends. That is the rule the whole citation story rests
 * on: a citation must quote the document, and the only way to be sure of that
 * is to take the text from the row the document produced (docs/PRD.md §7).
 */

export async function listAnnotationsFor(
  projectId: string,
  evidenceId: string,
): Promise<AnnotationSummary[]> {
  const access = await requireUnlocked(projectId);
  await assertEvidenceInProject(access.identity.userId, projectId, evidenceId);

  return repo.listAnnotations(access.identity.userId, evidenceId);
}

export async function listCitationsFor(
  projectId: string,
  evidenceId: string,
): Promise<CitationSummary[]> {
  const access = await requireUnlocked(projectId);
  await assertEvidenceInProject(access.identity.userId, projectId, evidenceId);

  return repo.listCitations(access.identity.userId, evidenceId);
}

export async function createAnnotation(input: unknown): Promise<AnnotationSummary> {
  const parsed = createAnnotationSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError('VALIDATION_FAILED', parsed.error.issues[0]?.message ?? 'failed');
  }

  // The project's guards run before the evidence record is even read: a
  // locked project must answer "locked", not "not found".
  const access = await requireProjectWriter(parsed.data.projectId);
  const detail = await assertEvidenceInProject(
    access.identity.userId,
    parsed.data.projectId,
    parsed.data.evidenceId,
  );

  const annotation = await repo.insertAnnotation(access.identity.userId, {
    ...parsed.data,
    projectId: detail.projectId,
    workspaceId: detail.workspaceId,
    documentId: detail.documentId,
  });

  await recordAudit({
    workspaceId: detail.workspaceId,
    projectId: detail.projectId,
    actorId: access.identity.userId,
    action: 'annotation.created',
    targetType: 'annotation',
    targetId: annotation.id,
    // The page, not the text: the selection is document content.
    meta: { pdfPage: parsed.data.pdfPage },
  });

  return annotation;
}

export async function removeAnnotation(
  projectId: string,
  annotationId: string,
): Promise<void> {
  const access = await requireProjectWriter(projectId);
  const context = await repo.readAnnotationContext(access.identity.userId, annotationId);

  if (!context || context.projectId !== projectId) {
    throw new AppError('NOT_FOUND', 'Highlight not found.');
  }

  await repo.deleteAnnotation(access.identity.userId, annotationId);

  await recordAudit({
    workspaceId: context.workspaceId,
    projectId: context.projectId,
    actorId: access.identity.userId,
    action: 'annotation.deleted',
    targetType: 'annotation',
    targetId: annotationId,
  });
}

export async function createCitation(input: unknown): Promise<CitationSummary> {
  const parsed = createCitationSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError('VALIDATION_FAILED', parsed.error.issues[0]?.message ?? 'failed');
  }

  const access = await requireProjectWriter(parsed.data.projectId);
  const context = await repo.readAnnotationContext(
    access.identity.userId,
    parsed.data.annotationId,
  );

  if (!context || context.projectId !== parsed.data.projectId) {
    throw new AppError('NOT_FOUND', 'Highlight not found.');
  }

  // The quote comes from the stored highlight. Accepting it from the caller
  // would make "the citation quotes the document" an assumption rather than a
  // fact, and that assumption is exactly what a citation is for.
  const quote = context.selectedText ?? '';

  const citation = await repo.insertCitation(access.identity.userId, {
    workspaceId: context.workspaceId,
    projectId: context.projectId,
    evidenceId: context.evidenceId,
    documentId: context.documentId,
    annotationId: parsed.data.annotationId,
    pdfPage: context.pdfPage,
    printedPage: parsed.data.printedPage ?? null,
    quote,
    label: citationLabel({
      evidenceNumber: context.evidenceNumber,
      pdfPage: context.pdfPage,
      printedPage: parsed.data.printedPage ?? null,
    }),
  });

  await recordAudit({
    workspaceId: context.workspaceId,
    projectId: context.projectId,
    actorId: access.identity.userId,
    action: 'citation.created',
    targetType: 'citation',
    targetId: citation.id,
    meta: { pdfPage: context.pdfPage ?? 0 },
  });

  return citation;
}

/**
 * Confirms the evidence record is the one the caller named, in the project
 * they named.
 *
 * An id from another project is reported as "not found" rather than
 * "forbidden", so ids cannot be probed for existence (docs/SECURITY.md T5).
 */
async function assertEvidenceInProject(
  userId: string,
  projectId: string,
  evidenceId: string,
) {
  const detail = await readEvidenceDetail(userId, evidenceId);

  if (!detail || detail.projectId !== projectId) {
    throw new AppError('NOT_FOUND', 'Evidence not found.');
  }

  return detail;
}
