-- 0009_ai_analysis.sql
-- Analysis jobs, results, findings and chat.
--
-- Everything a model produces lands here as a proposal with a verification
-- status, never as an established fact (docs/PRD.md §2).

create table analysis_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  job_type text not null
    check (job_type in ('ingest', 'summary', 'multi_doc', 'cross_case',
                        'contradiction', 'gap', 'custom', 'report')),
  -- { evidence_ids?, case_ids?, project_ids? }
  scope jsonb not null,
  params jsonb not null default '{}'::jsonb,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  progress int not null default 0 check (progress between 0 and 100),
  attempts int not null default 0 check (attempts >= 0),
  -- Set by the worker that claimed the row with FOR UPDATE SKIP LOCKED.
  locked_by text,
  locked_at timestamptz,
  error text,
  requested_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create index analysis_jobs_queue_idx on analysis_jobs (status, created_at);
create index analysis_jobs_project_idx on analysis_jobs (project_id, created_at desc);

create table analysis_results (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  job_id uuid references analysis_jobs(id) on delete set null,
  analysis_type text not null,
  scope jsonb not null,
  -- Cache key: identical scope + prompt returns the stored result instead of
  -- paying for the same analysis twice.
  scope_hash text,
  provider text not null,
  model text not null,
  -- The five-layer structure plus citations (docs/API_SPEC.md §10.3).
  output jsonb not null,
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index analysis_results_cache_idx
  on analysis_results (project_id, analysis_type, scope_hash);

create table analysis_findings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  result_id uuid not null references analysis_results(id) on delete cascade,
  finding_code text not null,
  finding_type text not null,
  description text not null,
  -- { evidence_id, citation_id, quote, page }
  source_a jsonb not null,
  source_b jsonb,
  explanation text,
  -- Required by product rule: a discrepancy is never reported without the
  -- innocent readings of it (docs/PRD.md §12.D).
  alternative_explanations text[] not null default '{}',
  severity text not null default 'info' check (severity in ('info', 'attention', 'high')),
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'confirmed', 'dismissed', 'needs_info')),
  suggested_followup text,
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (result_id, finding_code)
);

create index analysis_findings_project_idx on analysis_findings (project_id, verification_status);

create table ai_chat_sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  title text not null default 'New chat',
  scope jsonb not null default '{}'::jsonb,
  provider text,
  model text,
  is_favorite boolean not null default false,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index ai_chat_sessions_project_idx on ai_chat_sessions (project_id, updated_at desc)
  where deleted_at is null;

create trigger ai_chat_sessions_touch
  before update on ai_chat_sessions
  for each row execute function app.touch_updated_at();

create table ai_chat_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  session_id uuid not null references ai_chat_sessions(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  structured jsonb,
  -- Only citations that survived the citation validator are stored
  -- (docs/ARCHITECTURE.md §6).
  citations jsonb not null default '[]'::jsonb,
  tokens_in int check (tokens_in is null or tokens_in >= 0),
  tokens_out int check (tokens_out is null or tokens_out >= 0),
  provider text,
  model text,
  stopped boolean not null default false,
  created_at timestamptz not null default now()
);

create index ai_chat_messages_session_idx on ai_chat_messages (session_id, created_at);
