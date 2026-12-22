import 'server-only';

import { withUser } from '@/server/db';
import { AppError } from '@/server/errors';
import type { ProjectCreateInput, ProjectSummary } from '@/shared/types/project';

interface ProjectRow {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  category: string | null;
  status: ProjectSummary['status'];
  is_locked: boolean;
  role: ProjectSummary['role'];
  unlocked: boolean;
  case_count: number;
  evidence_count: number;
  updated_at: string;
}

function toSummary(row: ProjectRow): ProjectSummary {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    description: row.description,
    category: row.category,
    status: row.status,
    isLocked: row.is_locked,
    role: row.role,
    unlocked: row.unlocked,
    // A locked project reports no counts rather than zero. Zero would read as
    // "this project is empty", which is a different and wrong statement.
    caseCount: row.unlocked ? row.case_count : null,
    evidenceCount: row.unlocked ? row.evidence_count : null,
    updatedAt: row.updated_at,
  };
}

const PROJECT_SELECT = `
  select p.id,
         p.workspace_id,
         p.name,
         p.description,
         p.category,
         p.status,
         p.is_locked,
         app.project_role(p.id) as role,
         app.is_project_unlocked(p.id) as unlocked,
         (select count(*)::int from cases c
           where c.project_id = p.id and c.deleted_at is null) as case_count,
         (select count(*)::int from evidence e
           where e.project_id = p.id and e.deleted_at is null) as evidence_count,
         to_char(p.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as updated_at
    from projects p
`;

export interface ProjectListFilter {
  workspaceId?: string | undefined;
  /**
   * Which lifecycle states to include. Archived projects are left out by
   * default: an archive that still clutters the list is only a label.
   */
  status?: 'active' | 'archived' | 'all';
  limit?: number;
}

export async function listProjectsForUser(
  userId: string,
  filter: ProjectListFilter = {},
): Promise<ProjectSummary[]> {
  const status = filter.status ?? 'active';

  return withUser(userId, async (db) => {
    const rows = await db.query<ProjectRow>(
      `${PROJECT_SELECT}
        where p.deleted_at is null
          and ($1::uuid is null or p.workspace_id = $1::uuid)
          and ($2 = 'all'
               or ($2 = 'archived' and p.status = 'archived')
               or ($2 = 'active' and p.status <> 'archived'))
        order by p.updated_at desc
        limit $3`,
      [filter.workspaceId ?? null, status, filter.limit ?? 200],
    );

    return rows.map(toSummary);
  });
}

/** How many projects in scope are archived, so the list can offer to show them. */
export async function countArchivedProjects(
  userId: string,
  workspaceId?: string,
): Promise<number> {
  return withUser(userId, async (db) => {
    const row = await db.maybeOne<{ n: number }>(
      `select count(*)::int as n
         from projects p
        where p.deleted_at is null
          and p.status = 'archived'
          and ($1::uuid is null or p.workspace_id = $1::uuid)`,
      [workspaceId ?? null],
    );

    return row?.n ?? 0;
  });
}

export async function getProject(
  userId: string,
  projectId: string,
): Promise<ProjectSummary | null> {
  return withUser(userId, async (db) => {
    const row = await db.maybeOne<ProjectRow>(
      `${PROJECT_SELECT} where p.id = $1 and p.deleted_at is null`,
      [projectId],
    );

    return row ? toSummary(row) : null;
  });
}

/**
 * Creates a project and the owner's membership row in one transaction, so a
 * failure cannot leave a project nobody can administer.
 */
export async function createProject(
  userId: string,
  input: ProjectCreateInput,
): Promise<string> {
  return withUser(userId, async (db) => {
    const project = await db.maybeOne<{ id: string }>(
      `insert into projects (workspace_id, name, description, category, owner_id, created_by)
       values ($1, $2, nullif($3, ''), nullif($4, ''), auth.uid(), auth.uid())
       returning id`,
      [input.workspaceId, input.name, input.description ?? '', input.category ?? ''],
    );

    if (!project) {
      throw new AppError('FORBIDDEN', 'Could not create the project.');
    }

    await db.query(
      `insert into project_members (project_id, workspace_id, user_id, role)
       values ($1, $2, auth.uid(), 'owner')`,
      [project.id, input.workspaceId],
    );

    return project.id;
  });
}

/**
 * Project lifecycle.
 *
 * Archiving is a status change and reverses cleanly. Deleting sets
 * `deleted_at` and nothing else: the rows stay, so a mistaken delete is
 * recoverable for the retention window (docs/SECURITY.md T20). Nothing in the
 * application issues a hard DELETE on a project.
 *
 * All three run as the user, so the `project_members_write_owner` policy —
 * not this code — is what decides whether they are allowed.
 */
export async function setProjectStatus(
  userId: string,
  projectId: string,
  status: 'active' | 'archived',
): Promise<void> {
  await withUser(userId, async (db) => {
    const rows = await db.query(
      `update projects
          set status = $2
        where id = $1 and deleted_at is null
        returning id`,
      [projectId, status],
    );

    if (rows.length === 0) {
      throw new AppError('NOT_FOUND', 'Project not found.');
    }
  });
}

export async function softDeleteProject(userId: string, projectId: string): Promise<void> {
  await withUser(userId, async (db) => {
    const rows = await db.query(
      `update projects
          set deleted_at = now()
        where id = $1 and deleted_at is null
        returning id`,
      [projectId],
    );

    if (rows.length === 0) {
      throw new AppError('NOT_FOUND', 'Project not found.');
    }
  });
}
