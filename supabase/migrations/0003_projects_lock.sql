-- 0003_projects_lock.sql
-- Projects (the access boundary) and the project password lock.
-- See docs/PRD.md §6 and docs/SECURITY.md §3.2.

create table projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name text not null,
  description text,
  category text,
  icon text not null default 'folder',
  color text not null default 'indigo',
  owner_id uuid not null references profiles(id),
  status text not null default 'active' check (status in ('active', 'archived', 'closed')),
  tags text[] not null default '{}',
  -- Whether an extra password is required on top of the account session.
  is_locked boolean not null default false,
  idle_lock_minutes int not null default 15 check (idle_lock_minutes between 5 and 240),
  unlock_ttl_minutes int not null default 480 check (unlock_ttl_minutes between 5 and 1440),
  relock_on_exit boolean not null default false,
  ai_config jsonb not null default '{}'::jsonb,
  stats jsonb not null default '{}'::jsonb,
  storage_used_bytes bigint not null default 0 check (storage_used_bytes >= 0),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (workspace_id, name)
);

create index projects_workspace_idx on projects (workspace_id) where deleted_at is null;

create trigger projects_touch
  before update on projects
  for each row execute function app.touch_updated_at();

create table project_members (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  role text not null check (role in ('owner', 'editor', 'contributor', 'viewer')),
  created_at timestamptz not null default now(),
  unique (project_id, user_id)
);

create index project_members_user_idx on project_members (user_id);

-- ---------------------------------------------------------------------------
-- Password hashes live in their own table with no RLS policy at all, so that
-- even a policy mistake elsewhere cannot expose them. Only the service role
-- (the server) can read or write this table.
-- ---------------------------------------------------------------------------
create table project_passwords (
  project_id uuid primary key references projects(id) on delete cascade,
  password_hash text not null,
  hash_algo text not null default 'argon2id',
  kind text not null default 'password' check (kind in ('password', 'pin')),
  failed_attempts int not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  rotated_at timestamptz,
  set_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger project_passwords_touch
  before update on project_passwords
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Unlock sessions are rows, not self-contained tokens, so that a lock action,
-- a logout or an admin can revoke them immediately. The cookie carries the
-- raw token; only its hash is stored.
-- ---------------------------------------------------------------------------
create table project_unlock_sessions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  token_hash text not null,
  ip_hash text,
  user_agent text,
  created_at timestamptz not null default now(),
  last_active_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoke_reason text
);

create index project_unlock_sessions_active_idx
  on project_unlock_sessions (project_id, user_id)
  where revoked_at is null;

create index project_unlock_sessions_expiry_idx on project_unlock_sessions (expires_at);
