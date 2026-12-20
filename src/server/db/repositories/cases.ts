import 'server-only';

import { withUser } from '@/server/db';
import { AppError } from '@/server/errors';
import type { CaseCreateInput, CaseSummary } from '@/shared/types/case';

interface CaseRow {
  id: string;
  project_id: string;
  name: string;
  case_number: string | null;
  case_type: string;
  jurisdiction: string | null;
  status: CaseSummary['status'];
  priority: CaseSummary['priority'];
  description: string | null;
  evidence_count: number;
  updated_at: string;
}

function toSummary(row: CaseRow): CaseSummary {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    caseNumber: row.case_number,
    caseType: row.case_type,
    jurisdiction: row.jurisdiction,
    status: row.status,
    priority: row.priority,
    description: row.description,
    evidenceCount: row.evidence_count,
    updatedAt: row.updated_at,
  };
}

const CASE_SELECT = `
  select c.id,
         c.project_id,
         c.name,
         c.case_number,
         c.case_type,
         c.jurisdiction,
         c.status,
         c.priority,
         c.description,
         (select count(*)::int
            from evidence_case_links l
            join evidence e on e.id = l.evidence_id and e.deleted_at is null
           where l.case_id = c.id) as evidence_count,
         to_char(c.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as updated_at
    from cases c
`;

export async function listCases(
  userId: string,
  projectId: string,
): Promise<CaseSummary[]> {
  return withUser(userId, async (db) => {
    const rows = await db.query<CaseRow>(
      `${CASE_SELECT}
        where c.project_id = $1 and c.deleted_at is null
        order by c.created_at`,
      [projectId],
    );

    return rows.map(toSummary);
  });
}

export async function getCase(
  userId: string,
  caseId: string,
): Promise<CaseSummary | null> {
  return withUser(userId, async (db) => {
    const row = await db.maybeOne<CaseRow>(
      `${CASE_SELECT} where c.id = $1 and c.deleted_at is null`,
      [caseId],
    );

    return row ? toSummary(row) : null;
  });
}

export async function createCase(
  userId: string,
  workspaceId: string,
  input: CaseCreateInput,
): Promise<string> {
  return withUser(userId, async (db) => {
    const row = await db.maybeOne<{ id: string }>(
      `insert into cases (workspace_id, project_id, name, case_number, case_type,
                          jurisdiction, priority, description, created_by)
       values ($1, $2, $3, nullif($4, ''), coalesce(nullif($5, ''), 'custom'),
               nullif($6, ''), $7, nullif($8, ''), auth.uid())
       returning id`,
      [
        workspaceId,
        input.projectId,
        input.name,
        input.caseNumber ?? '',
        input.caseType ?? '',
        input.jurisdiction ?? '',
        input.priority,
        input.description ?? '',
      ],
    );

    if (!row) {
      throw new AppError('FORBIDDEN', 'Could not create the case.');
    }

    return row.id;
  });
}
