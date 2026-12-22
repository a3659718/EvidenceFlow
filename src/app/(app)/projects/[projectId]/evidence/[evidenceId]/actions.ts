'use server';

import { isAppError } from '@/server/errors';
import {
  createAnnotation,
  createCitation,
  removeAnnotation,
} from '@/server/services/annotations';
import type { AnnotationSummary, CitationSummary } from '@/shared/types/annotation';

/**
 * Highlight and citation actions.
 *
 * Server actions rather than route handlers: the payloads are small JSON, and
 * Next's own Origin check covers them (docs/API_SPEC.md §2).
 */
export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string };

function fail(error: unknown): { ok: false; code: string } {
  if (isAppError(error)) return { ok: false, code: error.code };
  throw error;
}

export async function createAnnotationAction(
  input: unknown,
): Promise<ActionResult<AnnotationSummary>> {
  try {
    return { ok: true, data: await createAnnotation(input) };
  } catch (error) {
    return fail(error);
  }
}

export async function deleteAnnotationAction(
  projectId: string,
  annotationId: string,
): Promise<ActionResult<null>> {
  try {
    await removeAnnotation(projectId, annotationId);
    return { ok: true, data: null };
  } catch (error) {
    return fail(error);
  }
}

export async function createCitationAction(
  input: unknown,
): Promise<ActionResult<CitationSummary>> {
  try {
    return { ok: true, data: await createCitation(input) };
  } catch (error) {
    return fail(error);
  }
}
