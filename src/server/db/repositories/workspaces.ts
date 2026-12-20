import 'server-only';

import { withUser } from '@/server/db';

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  plan: string;
  role: string;
  projectCount: number;
}

/**
 * Workspaces this user belongs to.
 *
 * The query carries no user id: RLS resolves `auth.uid()` from the claims set
 * by `withUser`, so a bug in this file cannot widen the result set.
 */
export async function listWorkspacesForUser(userId: string): Promise<WorkspaceSummary[]> {
  return withUser(userId, async (db) => {
    const rows = await db.query<{
      id: string;
      name: string;
      slug: string;
      plan: string;
      role: string;
      project_count: number;
    }>(
      `select w.id,
              w.name,
              w.slug,
              w.plan,
              m.role,
              (select count(*)::int
                 from projects p
                where p.workspace_id = w.id
                  and p.deleted_at is null) as project_count
         from workspaces w
         join workspace_members m on m.workspace_id = w.id and m.user_id = auth.uid()
        where w.deleted_at is null
        order by w.created_at`,
    );

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      plan: row.plan,
      role: row.role,
      projectCount: row.project_count,
    }));
  });
}
