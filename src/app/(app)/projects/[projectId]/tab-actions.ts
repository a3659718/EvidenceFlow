'use server';

import { isAppError } from '@/server/errors';
import { saveTabState } from '@/server/services/workspace-tabs';

/**
 * Persists a project's tab arrangement.
 *
 * Deliberately returns a plain result rather than throwing: this runs on a
 * timer in the background, and an unhandled rejection from a sync that the
 * user never asked for should not surface as an error overlay. A locked
 * project returns `skipped`, which is the normal outcome of a sync that was
 * already in flight when the project locked.
 */
export interface TabSyncResult {
  status: 'saved' | 'skipped' | 'failed';
  updatedAt?: string;
}

export async function syncTabsAction(
  projectId: string,
  payload: { tabs: unknown; activeTabId: string | null },
): Promise<TabSyncResult> {
  try {
    const updatedAt = await saveTabState(projectId, payload);
    return { status: 'saved', updatedAt };
  } catch (error) {
    if (isAppError(error)) {
      return { status: error.code === 'PROJECT_LOCKED' ? 'skipped' : 'failed' };
    }

    throw error;
  }
}
