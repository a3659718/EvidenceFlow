import 'server-only';

import { withUser } from '@/server/db';

/**
 * Cross-project totals for the dashboard.
 *
 * Every count here runs as the user under RLS, so a locked project the caller
 * has not unlocked contributes **nothing** to the case and evidence totals —
 * the policies refuse the rows, this code does not filter them out afterwards.
 *
 * That makes the totals honest but incomplete, and an incomplete number
 * presented as a total is a lie by omission. `lockedProjects` is counted
 * separately so the page can say how many projects were left out instead of
 * quietly under-reporting (docs/PRD.md §2).
 */
export interface DashboardTotals {
  projects: number;
  archivedProjects: number;
  /** Locked and not unlocked in this request: excluded from every count below. */
  lockedProjects: number;
  cases: number;
  openCases: number;
  evidence: number;
  evidenceWithoutFile: number;
  unverifiedEvidence: number;
}

export async function readDashboardTotals(
  userId: string,
  workspaceId: string | null,
): Promise<DashboardTotals> {
  return withUser(userId, async (db) => {
    const row = await db.maybeOne<Record<keyof DashboardTotals, number>>(
      `with scope as (
         select p.id, p.status, app.is_project_unlocked(p.id) as unlocked
           from projects p
          where p.deleted_at is null
            and ($1::uuid is null or p.workspace_id = $1::uuid)
       )
       select
         (select count(*)::int from scope where status <> 'archived') as "projects",
         (select count(*)::int from scope where status = 'archived') as "archivedProjects",
         (select count(*)::int from scope where not unlocked) as "lockedProjects",
         (select count(*)::int from cases c
            join scope s on s.id = c.project_id
           where c.deleted_at is null) as "cases",
         (select count(*)::int from cases c
            join scope s on s.id = c.project_id
           where c.deleted_at is null and c.status not in ('closed', 'archived')) as "openCases",
         (select count(*)::int from evidence e
            join scope s on s.id = e.project_id
           where e.deleted_at is null) as "evidence",
         (select count(*)::int from evidence e
            join scope s on s.id = e.project_id
           where e.deleted_at is null and e.storage_path is null) as "evidenceWithoutFile",
         (select count(*)::int from evidence e
            join scope s on s.id = e.project_id
           where e.deleted_at is null and e.verification_status = 'unverified')
           as "unverifiedEvidence"`,
      [workspaceId],
    );

    return (
      row ?? {
        projects: 0,
        archivedProjects: 0,
        lockedProjects: 0,
        cases: 0,
        openCases: 0,
        evidence: 0,
        evidenceWithoutFile: 0,
        unverifiedEvidence: 0,
      }
    );
  });
}

/** Evidence processing states across the scope, for the status strip. */
export async function readProcessingBreakdown(
  userId: string,
  workspaceId: string | null,
): Promise<Record<string, number>> {
  return withUser(userId, async (db) => {
    const rows = await db.query<{ processing_status: string; n: number }>(
      `select e.processing_status, count(*)::int as n
         from evidence e
         join projects p on p.id = e.project_id
        where e.deleted_at is null
          and p.deleted_at is null
          and ($1::uuid is null or p.workspace_id = $1::uuid)
        group by e.processing_status
        order by e.processing_status`,
      [workspaceId],
    );

    return Object.fromEntries(rows.map((row) => [row.processing_status, row.n]));
  });
}
