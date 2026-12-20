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

export async function listProjectsForUser(
  userId: string,
  workspaceId?: string,
): Promise<ProjectSummary[]> {
  return withUser(userId, async (db) => {
    const rows = await db.query<ProjectRow>(
      `${PROJECT_SELECT}
        where p.deleted_at is null
          and ($1::uuid is null or p.workspace_id = $1::uuid)
        order by p.updated_at desc`,
      [workspaceId ?? null],
    );

    return rows.map(toSummary);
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
