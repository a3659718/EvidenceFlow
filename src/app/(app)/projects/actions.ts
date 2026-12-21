'use server';

import { revalidatePath } from 'next/cache';

import { createCaseInProject } from '@/server/services/cases';
import { createProjectForUser } from '@/server/services/projects';
import { isAppError } from '@/server/errors';

/**
 * Server actions.
 *
 * Next.js verifies the Origin header of every server action request, which
 * covers CSRF for these endpoints. Validation and authorization happen in the
 * service, not here: this layer only turns FormData into a plain object and an
 * error into a message the form can show (docs/API_SPEC.md §2).
 */

export interface FormState {
  error?: string;
  /** The message key for a validation failure, resolved by the client. */
  errorKey?: string;
  /**
   * Set only when a submit actually succeeded.
   *
   * A form cannot tell "nothing has happened yet" from "the last submit was
   * clean" by looking at the absence of an error, and treating the initial
   * state as success made the forms clear themselves the moment they hydrated
   * — wiping anything typed before React caught up.
   */
  ok?: true;
}

function text(data: FormData, key: string): string {
  const value = data.get(key);
  return typeof value === 'string' ? value : '';
}

/** Turns a thrown AppError into form state; anything else is re-thrown. */
function toFormState(error: unknown): FormState {
  if (isAppError(error)) {
    return error.code === 'VALIDATION_FAILED'
      ? { errorKey: error.message }
      : { error: error.code };
  }

  throw error;
}

export async function createProjectAction(
  _previous: FormState,
  data: FormData,
): Promise<FormState> {
  try {
    await createProjectForUser({
      workspaceId: text(data, 'workspaceId'),
      name: text(data, 'name'),
      description: text(data, 'description'),
      category: text(data, 'category'),
    });
  } catch (error) {
    return toFormState(error);
  }

  revalidatePath('/projects');
  return { ok: true };
}

export async function createCaseAction(
  _previous: FormState,
  data: FormData,
): Promise<FormState> {
  const projectId = text(data, 'projectId');

  try {
    await createCaseInProject({
      projectId,
      name: text(data, 'name'),
      caseNumber: text(data, 'caseNumber'),
      caseType: text(data, 'caseType'),
      jurisdiction: text(data, 'jurisdiction'),
      priority: (text(data, 'priority') || 'normal') as 'low' | 'normal' | 'high' | 'urgent',
      description: text(data, 'description'),
    });
  } catch (error) {
    return toFormState(error);
  }

  revalidatePath(`/projects/${projectId}`);
  return { ok: true };
}
