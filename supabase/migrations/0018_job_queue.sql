-- 0018_job_queue.sql
-- Claiming work without two workers doing the same job (M8).
-- See docs/ARCHITECTURE.md §5.
--
-- `for update skip locked` is the whole point. Without it, two workers that
-- read the queue at the same moment both see the same queued row, both update
-- it, and the document is processed twice — or, worse, one of them overwrites
-- the other's result. With it, the second worker's lock attempt skips the row
-- the first has taken and it moves on to the next.
--
-- The claim is a single statement, so there is no window between reading and
-- marking: the row is locked, updated and returned, or it is not claimed.

create index if not exists analysis_jobs_queue_idx
  on analysis_jobs (status, created_at)
  where status = 'queued';

create or replace function app.claim_analysis_job(p_worker text, p_job_type text default null)
returns analysis_jobs
language sql
security definer
set search_path = ''
as $$
  update public.analysis_jobs
     set status = 'running',
         locked_by = p_worker,
         locked_at = now(),
         started_at = coalesce(started_at, now()),
         attempts = attempts + 1
   where id = (
     select j.id
       from public.analysis_jobs j
      where j.status = 'queued'
        and (p_job_type is null or j.job_type = p_job_type)
      order by j.created_at
      for update skip locked
      limit 1
   )
  returning *;
$$;

comment on function app.claim_analysis_job(text, text) is
  'Claims the oldest queued job for one worker. Returns no row when the queue is empty.';

-- Not for `authenticated`: claiming work is something the server does on its
-- own behalf, never something a session asks for directly.
revoke all on function app.claim_analysis_job(text, text) from authenticated, anon;

-- ---------------------------------------------------------------------------
-- Jobs abandoned by a worker that died mid-run.
--
-- Without this a crash leaves a row in `running` for ever and the document is
-- never processed again — the failure mode that makes people distrust a queue.
-- ---------------------------------------------------------------------------
create or replace function app.requeue_stalled_jobs(p_older_than_minutes int default 15)
returns int
language sql
security definer
set search_path = ''
as $$
  with revived as (
    update public.analysis_jobs
       set status = 'queued',
           locked_by = null,
           locked_at = null,
           error = 'requeued after the worker stopped responding'
     where status = 'running'
       and locked_at < now() - make_interval(mins => p_older_than_minutes)
       -- Three attempts is enough to tell a transient failure from a document
       -- this build cannot read.
       and attempts < 3
    returning 1
  )
  select count(*)::int from revived;
$$;

revoke all on function app.requeue_stalled_jobs(int) from authenticated, anon;
