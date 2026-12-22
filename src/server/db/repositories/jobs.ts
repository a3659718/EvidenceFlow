import 'server-only';

import { withService, withUser } from '@/server/db';
import { AppError } from '@/server/errors';
import type { JobStatus, JobSummary } from '@/shared/types/job';

/**
 * The job queue.
 *
 * Claiming runs as the service role, because a worker acts on the system's
 * behalf rather than a user's; everything a person can see or ask for goes
 * through `withUser` and the ordinary policies.
 */

interface JobRow {
  id: string;
  project_id: string;
  workspace_id: string;
  job_type: string;
  status: JobStatus;
  progress: number;
  attempts: number;
  error: string | null;
  scope: { evidenceIds?: string[] } | null;
  created_at: string;
  finished_at: string | null;
}

function toSummary(row: JobRow): JobSummary {
  return {
    id: row.id,
    projectId: row.project_id,
    jobType: row.job_type,
    status: row.status,
    progress: row.progress,
    attempts: row.attempts,
    error: row.error,
    evidenceIds: row.scope?.evidenceIds ?? [],
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  };
}

const JOB_SELECT = `
  select id, project_id, workspace_id, job_type, status, progress, attempts, error, scope,
         to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at,
         to_char(finished_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as finished_at
    from analysis_jobs
`;

export async function enqueueIngestJob(
  userId: string,
  input: { workspaceId: string; projectId: string; evidenceId: string },
): Promise<JobSummary> {
  return withUser(userId, async (db) => {
    const row = await db.maybeOne<JobRow>(
      `with inserted as (
         insert into analysis_jobs (workspace_id, project_id, job_type, scope, requested_by)
         values ($1, $2, 'ingest', $3::jsonb, auth.uid())
         returning *
       )
       select id, project_id, workspace_id, job_type, status, progress, attempts, error, scope,
              to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at,
              to_char(finished_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as finished_at
         from inserted`,
      [input.workspaceId, input.projectId, JSON.stringify({ evidenceIds: [input.evidenceId] })],
    );

    if (!row) throw new AppError('FORBIDDEN', 'Could not queue the job.');

    return toSummary(row);
  });
}

export interface ClaimedJob extends JobSummary {
  workspaceId: string;
}

/**
 * Takes the oldest queued job, or returns null when there is nothing to do.
 *
 * The `for update skip locked` that makes this safe lives in the SQL function
 * (migration 0018), not here: two workers must never be able to read the same
 * row between a SELECT and an UPDATE issued from the application.
 */
export async function claimJob(worker: string): Promise<ClaimedJob | null> {
  return withService(async (db) => {
    const row = await db.maybeOne<JobRow>(
      `select j.id, j.project_id, j.workspace_id, j.job_type, j.status, j.progress,
              j.attempts, j.error, j.scope,
              to_char(j.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at,
              to_char(j.finished_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as finished_at
         from app.claim_analysis_job($1, 'ingest') j
        where j.id is not null`,
      [worker],
    );

    return row ? { ...toSummary(row), workspaceId: row.workspace_id } : null;
  });
}

export async function finishJob(
  jobId: string,
  outcome: { status: Extract<JobStatus, 'succeeded' | 'failed'>; error?: string },
): Promise<void> {
  await withService(async (db) => {
    await db.query(
      `update analysis_jobs
          set status = $2,
              progress = case when $2 = 'succeeded' then 100 else progress end,
              error = nullif($3, ''),
              locked_by = null,
              locked_at = null,
              finished_at = now()
        where id = $1`,
      [jobId, outcome.status, outcome.error ?? ''],
    );
  });
}

export async function setJobProgress(jobId: string, progress: number): Promise<void> {
  await withService(async (db) => {
    await db.query('update analysis_jobs set progress = $2 where id = $1', [
      jobId,
      Math.min(100, Math.max(0, Math.round(progress))),
    ]);
  });
}

export async function listJobsForProject(
  userId: string,
  projectId: string,
  limit = 20,
): Promise<JobSummary[]> {
  return withUser(userId, async (db) => {
    const rows = await db.query<JobRow>(
      `${JOB_SELECT} where project_id = $1 order by created_at desc limit $2`,
      [projectId, limit],
    );

    return rows.map(toSummary);
  });
}

export async function readJob(userId: string, jobId: string): Promise<JobSummary | null> {
  return withUser(userId, async (db) => {
    const row = await db.maybeOne<JobRow>(`${JOB_SELECT} where id = $1`, [jobId]);
    return row ? toSummary(row) : null;
  });
}

/**
 * Moves a job between states, refusing a transition the machine does not
 * allow. The check is in SQL as well as in the service, so a second caller
 * cannot move a job the service has already finished.
 */
export async function transitionJob(
  userId: string,
  jobId: string,
  to: JobStatus,
  from: readonly JobStatus[],
): Promise<boolean> {
  return withUser(userId, async (db) => {
    const rows = await db.query(
      `update analysis_jobs
          set status = $2,
              error = case when $2 = 'queued' then null else error end,
              finished_at = case when $2 in ('cancelled') then now() else finished_at end
        where id = $1 and status = any($3)
        returning id`,
      [jobId, to, from],
    );

    return rows.length > 0;
  });
}

export async function requeueStalledJobs(olderThanMinutes = 15): Promise<number> {
  const row = await withService(async (db) =>
    db.maybeOne<{ requeue_stalled_jobs: number }>(
      'select app.requeue_stalled_jobs($1) as requeue_stalled_jobs',
      [olderThanMinutes],
    ),
  );

  return row?.requeue_stalled_jobs ?? 0;
}
