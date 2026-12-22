'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { isAppError } from '@/server/errors';
import {
  archiveProject,
  deleteProject,
  restoreProject,
} from '@/server/services/project-lifecycle';

/**
 * Project lifecycle actions.
 *
 * Authorization, the unlocked-project requirement and the typed-name
 * confirmation all live in the service; this layer only shapes the result for
 * the form (docs/API_SPEC.md §2).
 */
export interface LifecycleFormState {
  error?: string;
  errorKey?: string;
  done?: 'archived' | 'restored';
}

function text(data: FormData, key: string): string {
  const value = data.get(key);
  return typeof value === 'string' ? value : '';
}

function toState(error: unknown): LifecycleFormState {
  if (isAppError(error)) {
    return error.code === 'VALIDATION_FAILED'
      ? { errorKey: error.message }
      : { error: error.code };
  }

  throw error;
}

export async function archiveProjectAction(
  _previous: LifecycleFormState,
  data: FormData,
): Promise<LifecycleFormState> {
  const projectId = text(data, 'projectId');

  try {
    await archiveProject(projectId);
  } catch (error) {
    return toState(error);
  }

  revalidatePath('/projects');
  revalidatePath(`/projects/${projectId}`, 'layout');
  return { done: 'archived' };
}

export async function restoreProjectAction(
  _previous: LifecycleFormState,
  data: FormData,
): Promise<LifecycleFormState> {
  const projectId = text(data, 'projectId');

  try {
    await restoreProject(projectId);
  } catch (error) {
    return toState(error);
  }

  revalidatePath('/projects');
  revalidatePath(`/projects/${projectId}`, 'layout');
  return { done: 'restored' };
}

export async function deleteProjectAction(
  _previous: LifecycleFormState,
  data: FormData,
): Promise<LifecycleFormState> {
  const projectId = text(data, 'projectId');

  try {
    await deleteProject(projectId, text(data, 'confirmation'));
  } catch (error) {
    return toState(error);
  }

  revalidatePath('/projects');
  // The project is gone from every list, so staying on its settings page
  // would show a 404. redirect() throws, so it must sit outside the try.
  redirect('/projects');
}
