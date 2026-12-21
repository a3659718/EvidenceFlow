'use server';

import { revalidatePath } from 'next/cache';

import { isAppError } from '@/server/errors';
import {
  changeProjectPassword,
  lockProjectNow,
  removeProjectPassword,
  setProjectPassword,
  unlockProject,
} from '@/server/services/project-lock';

/**
 * Project lock actions.
 *
 * Password fields arrive as FormData and are passed straight to the service.
 * They are never put into form state, never revalidated into a cache key and
 * never logged: the only thing that comes back is a message key
 * (docs/SECURITY.md T11).
 */

export interface LockFormState {
  /** An AppError code, for failures that are not about the input. */
  error?: string;
  /** A message key the form resolves, e.g. `passwordWrong`. */
  errorKey?: string;
  /** Set on a successful submit, so the form can report it. */
  done?: 'unlocked' | 'locked' | 'passwordSet' | 'passwordChanged' | 'passwordRemoved';
}

function text(data: FormData, key: string): string {
  const value = data.get(key);
  return typeof value === 'string' ? value : '';
}

function toState(error: unknown): LockFormState {
  if (isAppError(error)) {
    // A wrong password and a rate-limited attempt both carry a key the form
    // turns into wording; everything else is reported by code only, so that an
    // internal message cannot reach the page.
    if (error.code === 'VALIDATION_FAILED' || error.code === 'RATE_LIMITED') {
      return { errorKey: error.message };
    }
    return { error: error.code };
  }

  throw error;
}

export async function unlockProjectAction(
  _previous: LockFormState,
  data: FormData,
): Promise<LockFormState> {
  const projectId = text(data, 'projectId');

  try {
    await unlockProject(projectId, { password: text(data, 'password') });
  } catch (error) {
    return toState(error);
  }

  revalidatePath(`/projects/${projectId}`, 'layout');
  return { done: 'unlocked' };
}

export async function lockProjectAction(
  _previous: LockFormState,
  data: FormData,
): Promise<LockFormState> {
  const projectId = text(data, 'projectId');

  try {
    await lockProjectNow(projectId);
  } catch (error) {
    return toState(error);
  }

  revalidatePath(`/projects/${projectId}`, 'layout');
  return { done: 'locked' };
}

export async function setProjectPasswordAction(
  _previous: LockFormState,
  data: FormData,
): Promise<LockFormState> {
  const projectId = text(data, 'projectId');

  try {
    await setProjectPassword(projectId, {
      password: text(data, 'password'),
      confirm: text(data, 'confirm'),
    });
  } catch (error) {
    return toState(error);
  }

  revalidatePath(`/projects/${projectId}`, 'layout');
  return { done: 'passwordSet' };
}

export async function changeProjectPasswordAction(
  _previous: LockFormState,
  data: FormData,
): Promise<LockFormState> {
  const projectId = text(data, 'projectId');

  try {
    await changeProjectPassword(projectId, {
      currentPassword: text(data, 'currentPassword'),
      password: text(data, 'password'),
      confirm: text(data, 'confirm'),
    });
  } catch (error) {
    return toState(error);
  }

  revalidatePath(`/projects/${projectId}`, 'layout');
  return { done: 'passwordChanged' };
}

export async function removeProjectPasswordAction(
  _previous: LockFormState,
  data: FormData,
): Promise<LockFormState> {
  const projectId = text(data, 'projectId');

  try {
    await removeProjectPassword(projectId, {
      currentPassword: text(data, 'currentPassword'),
    });
  } catch (error) {
    return toState(error);
  }

  revalidatePath(`/projects/${projectId}`, 'layout');
  return { done: 'passwordRemoved' };
}
