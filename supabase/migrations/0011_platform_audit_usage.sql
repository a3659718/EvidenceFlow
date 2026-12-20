-- 0011_platform_audit_usage.sql
-- Preferences, saved searches, tab state, audit log and usage metering.

create table saved_searches (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid references projects(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  name text not null,
  query jsonb not null,
  created_at timestamptz not null default now()
);

create index saved_searches_user_idx on saved_searches (user_id);

create table user_preferences (
  user_id uuid primary key references profiles(id) on delete cascade,
  prefs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create trigger user_preferences_touch
  before update on user_preferences
  for each row execute function app.touch_updated_at();

-- Open tabs per user per project, so a workspace can be restored on another
-- device or after signing in again (docs/ARCHITECTURE.md §7).
create table workspace_tabs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid references projects(id) on delete cascade,
  tabs jsonb not null default '[]'::jsonb,
  active_tab_id text,
  updated_at timestamptz not null default now(),
  unique (user_id, project_id)
);

create trigger workspace_tabs_touch
  before update on workspace_tabs
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Audit log
--
-- Append-only from the application's point of view: only the service role may
-- insert, and nobody may update or delete. meta must never contain document
-- text, passwords, tokens or signed URLs (docs/SECURITY.md T14).
-- ---------------------------------------------------------------------------
create table audit_logs (
  id bigserial primary key,
  workspace_id uuid references workspaces(id) on delete set null,
  project_id uuid references projects(id) on delete set null,
  actor_id uuid references profiles(id) on delete set null,
  action text not null,
  target_type text,
  target_id uuid,
  -- sha256(ip + daily salt), never the address itself.
  ip_hash text,
  user_agent text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index audit_logs_workspace_idx on audit_logs (workspace_id, created_at desc);
create index audit_logs_project_action_idx on audit_logs (project_id, action, created_at desc);

create table usage_records (
  id bigserial primary key,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  project_id uuid references projects(id) on delete set null,
  user_id uuid references profiles(id) on delete set null,
  kind text not null
    check (kind in ('ai_chat', 'ai_analysis', 'embedding', 'ocr', 'storage', 'export')),
  provider text,
  model text,
  tokens_in int check (tokens_in is null or tokens_in >= 0),
  tokens_out int check (tokens_out is null or tokens_out >= 0),
  units numeric,
  cost_estimate_usd numeric(12, 6),
  occurred_at timestamptz not null default now()
);

create index usage_records_workspace_idx on usage_records (workspace_id, occurred_at desc);
