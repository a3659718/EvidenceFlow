-- 0004_cases_evidence.sql
-- Cases and the evidence library.
--
-- Evidence belongs to the project, not to a case: the same document is linked
-- to many cases through evidence_case_links and stored once (docs/PRD.md §3).

create table cases (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  name text not null,
  case_number text,
  -- Free text with a suggested list in the UI, so users can add their own types.
  case_type text not null default 'custom',
  jurisdiction text,
  court_or_org text,
  description text,
  status text not null default 'open'
    check (status in ('open', 'in_progress', 'pending', 'closed', 'archived')),
  priority text not null default 'normal'
    check (priority in ('low', 'normal', 'high', 'urgent')),
  start_date date,
  important_dates jsonb not null default '[]'::jsonb,
  legal_issues text[] not null default '{}',
  claims_summary text,
  notes text,
  tags text[] not null default '{}',
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index cases_project_idx on cases (project_id) where deleted_at is null;

create trigger cases_touch
  before update on cases
  for each row execute function app.touch_updated_at();

create table evidence (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  -- 'E-001' / '聲證一' / 'Exhibit A' — assigned server-side in a transaction.
  evidence_number text not null,
  title text not null,
  original_filename text,
  file_type text,
  file_size bigint check (file_size is null or file_size >= 0),
  -- Always recomputed server-side; a client-supplied hash is only a dedupe hint.
  sha256 text,
  -- Private storage key. Never returned to the browser; downloads go through a
  -- short-lived signed URL (docs/SECURITY.md T3).
  storage_path text,
  source text,
  source_url text,
  received_date date,
  document_date date,
  document_date_precision text not null default 'day'
    check (document_date_precision in ('year', 'month', 'day', 'unknown')),
  category text,
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'verified', 'disputed', 'superseded')),
  confidentiality text not null default 'internal'
    check (confidentiality in ('public', 'internal', 'confidential', 'restricted')),
  description text,
  notes text,
  tags text[] not null default '{}',
  is_favorite boolean not null default false,
  current_version int not null default 1 check (current_version >= 1),
  processing_status text not null default 'pending'
    check (processing_status in ('pending', 'uploading', 'uploaded', 'processing',
                                 'ocr_processing', 'ai_analysis', 'review_required',
                                 'completed', 'failed')),
  processing_error text,
  page_count int check (page_count is null or page_count >= 0),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (project_id, evidence_number)
);

create index evidence_project_status_idx
  on evidence (project_id, processing_status)
  where deleted_at is null;

create index evidence_sha_idx on evidence (project_id, sha256);
create index evidence_tags_idx on evidence using gin (tags);

create trigger evidence_touch
  before update on evidence
  for each row execute function app.touch_updated_at();

create table evidence_case_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  evidence_id uuid not null references evidence(id) on delete cascade,
  case_id uuid not null references cases(id) on delete cascade,
  role_in_case text check (role_in_case is null
    or role_in_case in ('supporting', 'contradicting', 'reference')),
  -- The same exhibit can carry a different number in a different case.
  case_evidence_number text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  unique (evidence_id, case_id)
);

create index evidence_case_links_case_idx on evidence_case_links (case_id);

-- ---------------------------------------------------------------------------
-- Evidence numbering
--
-- Concurrent uploads must not collide, so the next number is taken under a row
-- lock on the project rather than computed from a count in application code.
-- ---------------------------------------------------------------------------
create table project_numbering (
  project_id uuid primary key references projects(id) on delete cascade,
  -- '{n}' is replaced by the sequence value, zero-padded to pad_width.
  template text not null default 'E-{n}',
  pad_width int not null default 3 check (pad_width between 1 and 8),
  next_value int not null default 1 check (next_value >= 1),
  updated_at timestamptz not null default now()
);

create or replace function app.next_evidence_number(p_project_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_template text;
  v_pad int;
  v_value int;
begin
  insert into public.project_numbering (project_id)
  values (p_project_id)
  on conflict (project_id) do nothing;

  update public.project_numbering
     set next_value = next_value + 1,
         updated_at = now()
   where project_id = p_project_id
  returning template, pad_width, next_value - 1
    into v_template, v_pad, v_value;

  return replace(v_template, '{n}', lpad(v_value::text, v_pad, '0'));
end;
$$;
