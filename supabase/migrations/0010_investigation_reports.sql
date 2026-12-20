-- 0010_investigation_reports.sql
-- Investigation board and report generation.

create table investigation_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  case_id uuid references cases(id) on delete set null,
  title text not null,
  description text,
  column_key text not null default 'new_lead'
    check (column_key in ('new_lead', 'to_investigate', 'in_progress', 'waiting',
                          'verification', 'completed', 'archived')),
  -- Fractional ordering: dragging a card between two others averages their
  -- positions instead of renumbering the column.
  position double precision not null default 1000,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  due_date date,
  source text,
  checklist jsonb not null default '[]'::jsonb,
  related_evidence_ids uuid[] not null default '{}',
  related_entity_ids uuid[] not null default '{}',
  assignee_id uuid references profiles(id) on delete set null,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index investigation_tasks_board_idx
  on investigation_tasks (project_id, column_key, position)
  where deleted_at is null;

create trigger investigation_tasks_touch
  before update on investigation_tasks
  for each row execute function app.touch_updated_at();

create table reports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  title text not null,
  report_type text not null,
  scope jsonb not null,
  status text not null default 'draft' check (status in ('draft', 'in_review', 'final')),
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  -- A report is only final once a person has reviewed it; generated text is
  -- never a finished document by itself (docs/PRD.md §19).
  check (status <> 'final' or (reviewed_by is not null and reviewed_at is not null))
);

create index reports_project_idx on reports (project_id) where deleted_at is null;

create trigger reports_touch
  before update on reports
  for each row execute function app.touch_updated_at();

create table report_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid not null references projects(id) on delete cascade,
  report_id uuid not null references reports(id) on delete cascade,
  version int not null check (version >= 1),
  content_md text not null,
  content_json jsonb,
  citations jsonb not null default '[]'::jsonb,
  generated_by text not null default 'ai' check (generated_by in ('ai', 'human', 'mixed')),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  unique (report_id, version)
);
