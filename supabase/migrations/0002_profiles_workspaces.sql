-- 0002_profiles_workspaces.sql
-- Identity and the workspace (team / billing) boundary.

create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text,
  avatar_url text,
  locale text not null default 'zh-Hant' check (locale in ('zh-Hant', 'en')),
  theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_touch
  before update on profiles
  for each row execute function app.touch_updated_at();

create table workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  owner_id uuid not null references profiles(id),
  plan text not null default 'free'
    check (plan in ('free', 'personal', 'professional', 'enterprise')),
  storage_used_bytes bigint not null default 0 check (storage_used_bytes >= 0),
  -- Provider/model preference only. Never a key (docs/SECURITY.md T13).
  ai_config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index workspaces_owner_idx on workspaces (owner_id) where deleted_at is null;

create trigger workspaces_touch
  before update on workspaces
  for each row execute function app.touch_updated_at();

create table workspace_members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member', 'viewer')),
  invited_by uuid references profiles(id),
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);

create index workspace_members_user_idx on workspace_members (user_id);

-- ---------------------------------------------------------------------------
-- New account bootstrap
--
-- Runs as the auth trigger so a user always has a profile and a personal
-- workspace by the time the first request arrives. security definer is required
-- because the inserting role is the auth service, not the new user.
-- ---------------------------------------------------------------------------
create or replace function app.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid;
  v_base_slug text;
  v_slug text;
  v_suffix int := 0;
  v_display text;
begin
  v_display := coalesce(
    nullif(new.raw_user_meta_data ->> 'display_name', ''),
    split_part(new.email, '@', 1)
  );

  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, v_display);

  -- Slugs are derived from the email local part, never from user-supplied HTML.
  v_base_slug := regexp_replace(lower(split_part(new.email, '@', 1)), '[^a-z0-9]+', '-', 'g');
  v_base_slug := trim(both '-' from v_base_slug);
  if v_base_slug = '' then
    v_base_slug := 'workspace';
  end if;

  v_slug := v_base_slug;
  while exists (select 1 from public.workspaces w where w.slug = v_slug) loop
    v_suffix := v_suffix + 1;
    v_slug := v_base_slug || '-' || v_suffix::text;
  end loop;

  insert into public.workspaces (name, slug, owner_id)
  values (v_display || '''s workspace', v_slug, new.id)
  returning id into v_workspace_id;

  insert into public.workspace_members (workspace_id, user_id, role, joined_at)
  values (v_workspace_id, new.id, 'owner', now());

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function app.handle_new_user();
