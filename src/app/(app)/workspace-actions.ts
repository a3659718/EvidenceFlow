'use server';

import { revalidatePath } from 'next/cache';

import { isAppError } from '@/server/errors';
import { selectWorkspace } from '@/server/services/workspace';

/**
 * Switches the workspace the user is looking at.
 *
 * Membership is checked in the service. A workspace id is not a secret — it is
 * on screen — but writing one the user has no business with would leave a
 * misleading preference behind, so an id they do not belong to is refused
 * rather than stored.
 */
export async function selectWorkspaceAction(workspaceId: string): Promise<void> {
  try {
    await selectWorkspace(workspaceId);
  } catch (error) {
    // A stale list in an open tab is the ordinary reason for this; the page
    // re-renders with the workspace unchanged.
    if (isAppError(error)) return;
    throw error;
  }

  revalidatePath('/', 'layout');
}
