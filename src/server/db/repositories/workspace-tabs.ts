import 'server-only';

import { withUser } from '@/server/db';
import type { WorkspaceTab } from '@/shared/types/workspace-tab';

/**
 * The stored tab set, one row per (user, project).
 *
 * Read and written as the user: `workspace_tabs_own` restricts every statement
 * to `user_id = auth.uid()`, so this file never has to filter by user and a
 * mistake here cannot reach another person's row.
 */
export interface StoredTabs {
  tabs: WorkspaceTab[];
  activeTabId: string | null;
  updatedAt: string;
}

export async function readStoredTabs(
  userId: string,
  projectId: string,
): Promise<StoredTabs | null> {
  return withUser(userId, async (db) => {
    const row = await db.maybeOne<{
      tabs: WorkspaceTab[];
      active_tab_id: string | null;
      updated_at: string;
    }>(
      `select tabs,
              active_tab_id,
              to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as updated_at
         from workspace_tabs
        where user_id = auth.uid() and project_id = $1`,
      [projectId],
    );

    if (!row) return null;

    return {
      // jsonb comes back parsed; the caller validates its shape before use.
      tabs: Array.isArray(row.tabs) ? row.tabs : [],
      activeTabId: row.active_tab_id,
      updatedAt: row.updated_at,
    };
  });
}

export async function writeStoredTabs(
  userId: string,
  input: {
    projectId: string;
    workspaceId: string;
    tabs: WorkspaceTab[];
    activeTabId: string | null;
  },
): Promise<string> {
  return withUser(userId, async (db) => {
    const row = await db.maybeOne<{ updated_at: string }>(
      `insert into workspace_tabs (user_id, workspace_id, project_id, tabs, active_tab_id)
       values (auth.uid(), $1, $2, $3::jsonb, $4)
       on conflict (user_id, project_id) do update
          set tabs = excluded.tabs,
              active_tab_id = excluded.active_tab_id,
              workspace_id = excluded.workspace_id,
              updated_at = now()
       returning to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as updated_at`,
      [input.workspaceId, input.projectId, JSON.stringify(input.tabs), input.activeTabId],
    );

    return row?.updated_at ?? new Date().toISOString();
  });
}

export async function clearStoredTabs(userId: string, projectId: string): Promise<void> {
  await withUser(userId, async (db) => {
    await db.query('delete from workspace_tabs where user_id = auth.uid() and project_id = $1', [
      projectId,
    ]);
  });
}
