-- 0008_events_claims.sql
-- Timeline events and the evidence matrix.
--
-- Date precision is stored next to every date. A date known only to the year is
-- stored as that year's 1 January with precision 'year', and the UI must render
-- it as a span across the year — never as a point on 1 January
-- (docs/PRD.md §14).

create table events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  title text not null,
  description text,
  start_date date,
  start_precision text not null default 'day'
    check (start_precision in ('year', 'month', 'day', 'hour', 'unknown')),
  end_date date,
  end_precision text not null default 'day'
    check (end_precision in ('year', 'month', 'day', 'hour', 'unknown')),
  event_type text not null default 'custom',
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'document_stated', 'verified', 'disputed')),
  source text not null default 'manual'
    check (source in ('manual', 'ai_suggested', 'imported')),
  notes text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (end_date is null or start_date is null or end_date >= start_date)
);

create index events_project_date_idx on events (project_id, start_date) where deleted_at is null;

create trigger events_touch
  before update on events
  for each row execute function app.touch_updated_at();

create table event_entity_links (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  event_id uuid not null references events(id) on delete cascade,
  entity_id uuid not null references entities(id) on delete cascade,
  role text,
  created_at timestamptz not null default now(),
  primary key (event_id, entity_id)
);

create table event_case_links (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  event_id uuid not null references events(id) on delete cascade,
  case_id uuid not null references cases(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, case_id)
);

create table event_evidence_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  event_id uuid not null references events(id) on delete cascade,
  evidence_id uuid not null references evidence(id) on delete cascade,
  citation_id uuid references citations(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (event_id, evidence_id, citation_id)
);

-- ---------------------------------------------------------------------------
-- Claims: the things to be proven, and what supports or contradicts them.
--
-- status is set by a person, never by a model, and a change requires a reason
-- (docs/PRD.md §17).
-- ---------------------------------------------------------------------------
create table claims (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  case_id uuid references cases(id) on delete set null,
  statement text not null,
  claim_type text not null default 'fact'
    check (claim_type in ('fact', 'legal_issue', 'investigation_question', 'hypothesis', 'claim')),
  status text not null default 'pending_review'
    check (status in ('supported', 'partially_supported', 'contradicted',
                      'insufficient_evidence', 'pending_review')),
  status_reason text,
  status_set_by uuid references profiles(id),
  status_set_at timestamptz,
  notes text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  -- Any status other than the initial one must say who decided and why.
  check (status = 'pending_review'
         or (status_reason is not null and status_set_by is not null and status_set_at is not null))
);

create index claims_project_idx on claims (project_id) where deleted_at is null;

create trigger claims_touch
  before update on claims
  for each row execute function app.touch_updated_at();

create table claim_evidence_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  claim_id uuid not null references claims(id) on delete cascade,
  evidence_id uuid references evidence(id) on delete cascade,
  citation_id uuid references citations(id) on delete set null,
  stance text not null
    check (stance in ('supporting', 'contradicting', 'neutral', 'missing', 'unverified')),
  note text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  -- 'missing' records a document that ought to exist but does not, so it is the
  -- one stance allowed without an evidence row.
  check (stance = 'missing' or evidence_id is not null)
);

create index claim_evidence_links_claim_idx on claim_evidence_links (claim_id);
