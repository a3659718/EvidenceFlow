-- 0012_rls_policies.sql
-- Row Level Security: the second line of defence behind the server-side guards.
--
-- The application never queries the database with the anon key; every request
-- goes through a route handler that checks membership and unlock state. These
-- policies exist so that a mistake in that code still cannot return another
-- tenant's data (docs/ARCHITECTURE.md ADR 4, docs/SECURITY.md T1–T3).
--
-- Helper functions are `security definer` so they can read membership tables
-- without recursing into the policies that depend on them.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function app.is_ws_member(p_workspace_id uuid, p_min_role text default 'viewer')
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.workspace_members m
     where m.workspace_id = p_workspace_id
       and m.user_id = auth.uid()
       and case p_min_role
             when 'owner'  then m.role = 'owner'
             when 'admin'  then m.role in ('owner', 'admin')
             when 'member' then m.role in ('owner', 'admin', 'member')
             else true
           end
  );
$$;

create or replace function app.project_role(p_project_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select pm.role
       from public.project_members pm
      where pm.project_id = p_project_id
        and pm.user_id = auth.uid()),
    -- Workspace owners and admins administer every project in the workspace,
    -- but they are still subject to the project lock below.
    (select 'owner'
       from public.projects p
       join public.workspace_members m on m.workspace_id = p.workspace_id
      where p.id = p_project_id
        and m.user_id = auth.uid()
        and m.role in ('owner', 'admin'))
  );
$$;

create or replace function app.can_read_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.project_role(p_project_id) is not null;
$$;

-- A locked project is readable only while this user holds a live unlock
-- session. Putting the check here means the lock survives a bug in the API
-- layer (docs/SECURITY.md T2).
create or replace function app.is_project_unlocked(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not exists (select 1 from public.projects p where p.id = p_project_id) then false
    when (select not p.is_locked from public.projects p where p.id = p_project_id) then true
    else exists (
      select 1
        from public.project_unlock_sessions s
       where s.project_id = p_project_id
         and s.user_id = auth.uid()
         and s.revoked_at is null
         and s.expires_at > now()
    )
  end;
$$;

create or replace function app.can_access_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.can_read_project(p_project_id) and app.is_project_unlocked(p_project_id);
$$;

create or replace function app.can_write_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.project_role(p_project_id) in ('owner', 'editor', 'contributor')
     and app.is_project_unlocked(p_project_id);
$$;

grant execute on all functions in schema app to authenticated;

-- ---------------------------------------------------------------------------
-- Grants
--
-- anon gets nothing: unauthenticated requests never read business data.
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke all on all tables in schema public from authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;

-- ---------------------------------------------------------------------------
-- Identity and workspace tables
-- ---------------------------------------------------------------------------

alter table profiles enable row level security;
alter table profiles force row level security;

create policy profiles_select_self_or_colleague on profiles
  for select to authenticated
  using (
    id = auth.uid()
    or exists (
      select 1
        from workspace_members mine
        join workspace_members theirs on theirs.workspace_id = mine.workspace_id
       where mine.user_id = auth.uid()
         and theirs.user_id = profiles.id
    )
  );

create policy profiles_update_self on profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

alter table workspaces enable row level security;
alter table workspaces force row level security;

create policy workspaces_select_member on workspaces
  for select to authenticated
  using (app.is_ws_member(id) and deleted_at is null);

create policy workspaces_insert_self_owned on workspaces
  for insert to authenticated
  with check (owner_id = auth.uid());

create policy workspaces_update_admin on workspaces
  for update to authenticated
  using (app.is_ws_member(id, 'admin'))
  with check (app.is_ws_member(id, 'admin'));

alter table workspace_members enable row level security;
alter table workspace_members force row level security;

create policy workspace_members_select_member on workspace_members
  for select to authenticated
  using (app.is_ws_member(workspace_id));

create policy workspace_members_write_admin on workspace_members
  for all to authenticated
  using (app.is_ws_member(workspace_id, 'admin'))
  with check (app.is_ws_member(workspace_id, 'admin'));

-- ---------------------------------------------------------------------------
-- Projects and the lock
-- ---------------------------------------------------------------------------

alter table projects enable row level security;
alter table projects force row level security;

-- A locked project still appears in the project list — the user has to see it
-- to unlock it. Its contents live in other tables, which require the unlock.
create policy projects_select_member on projects
  for select to authenticated
  using (app.can_read_project(id) and deleted_at is null);

create policy projects_insert_ws_member on projects
  for insert to authenticated
  with check (app.is_ws_member(workspace_id, 'member') and owner_id = auth.uid());

create policy projects_update_owner on projects
  for update to authenticated
  using (app.project_role(id) = 'owner')
  with check (app.project_role(id) = 'owner');

alter table project_members enable row level security;
alter table project_members force row level security;

create policy project_members_select on project_members
  for select to authenticated
  using (app.can_read_project(project_id));

create policy project_members_write_owner on project_members
  for all to authenticated
  using (app.project_role(project_id) = 'owner')
  with check (app.project_role(project_id) = 'owner');

-- Password hashes: RLS on, no policy, no grant. Only the service role, which
-- bypasses RLS, can touch this table (docs/SECURITY.md §3.2).
alter table project_passwords enable row level security;
alter table project_passwords force row level security;
revoke all on project_passwords from authenticated, anon;

-- Unlock sessions are created and revoked by the server. A user may read their
-- own rows so the UI can show the remaining time.
alter table project_unlock_sessions enable row level security;
alter table project_unlock_sessions force row level security;
revoke all on project_unlock_sessions from authenticated, anon;
grant select (id, project_id, user_id, created_at, last_active_at, expires_at, revoked_at)
  on project_unlock_sessions to authenticated;

create policy unlock_sessions_select_own on project_unlock_sessions
  for select to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Project-scoped content
--
-- Every one of these tables carries project_id, so one policy shape covers
-- them all: read requires membership plus an unlocked project, write
-- additionally requires a writer role. Generating them in a loop keeps the
-- rules identical — a hand-written policy per table is where the one typo that
-- leaks a tenant's data would live.
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
  has_deleted_at boolean;
  read_predicate text;
  project_scoped text[] := array[
    'cases',
    'evidence',
    'evidence_case_links',
    'documents',
    'document_versions',
    'document_pages',
    'document_chunks',
    'document_embeddings',
    'annotations',
    'citations',
    'entities',
    'entity_aliases',
    'entity_evidence_links',
    'relationships',
    'relationship_evidence_links',
    'events',
    'event_entity_links',
    'event_case_links',
    'event_evidence_links',
    'claims',
    'claim_evidence_links',
    'analysis_jobs',
    'analysis_results',
    'analysis_findings',
    'ai_chat_sessions',
    'ai_chat_messages',
    'investigation_tasks',
    'reports',
    'report_versions'
  ];
begin
  foreach t in array project_scoped loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);

    select exists (
      select 1
        from information_schema.columns c
       where c.table_schema = 'public'
         and c.table_name = t
         and c.column_name = 'deleted_at'
    ) into has_deleted_at;

    read_predicate := 'app.can_access_project(project_id)'
      || case when has_deleted_at then ' and deleted_at is null' else '' end;

    execute format(
      'create policy %I on public.%I for select to authenticated using (%s)',
      t || '_select', t, read_predicate);

    execute format(
      'create policy %I on public.%I for insert to authenticated with check (app.can_write_project(project_id))',
      t || '_insert', t);

    execute format(
      'create policy %I on public.%I for update to authenticated using (app.can_write_project(project_id)) with check (app.can_write_project(project_id))',
      t || '_update', t);

    execute format(
      'create policy %I on public.%I for delete to authenticated using (app.can_write_project(project_id))',
      t || '_delete', t);
  end loop;
end
$$;

-- Numbering state is read-only to clients; app.next_evidence_number() updates it.
alter table project_numbering enable row level security;
alter table project_numbering force row level security;
revoke all on project_numbering from authenticated, anon;
grant select on project_numbering to authenticated;

create policy project_numbering_select on project_numbering
  for select to authenticated
  using (app.can_access_project(project_id));

-- ---------------------------------------------------------------------------
-- Per-user tables
-- ---------------------------------------------------------------------------

alter table saved_searches enable row level security;
alter table saved_searches force row level security;

create policy saved_searches_own on saved_searches
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and app.is_ws_member(workspace_id));

alter table user_preferences enable row level security;
alter table user_preferences force row level security;

create policy user_preferences_own on user_preferences
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

alter table workspace_tabs enable row level security;
alter table workspace_tabs force row level security;

create policy workspace_tabs_own on workspace_tabs
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and app.is_ws_member(workspace_id));

-- ---------------------------------------------------------------------------
-- Audit and usage: readable by workspace admins, written only by the server.
-- ---------------------------------------------------------------------------

alter table audit_logs enable row level security;
alter table audit_logs force row level security;
revoke all on audit_logs from authenticated, anon;
grant select on audit_logs to authenticated;

create policy audit_logs_select_admin on audit_logs
  for select to authenticated
  using (workspace_id is not null and app.is_ws_member(workspace_id, 'admin'));

alter table usage_records enable row level security;
alter table usage_records force row level security;
revoke all on usage_records from authenticated, anon;
grant select on usage_records to authenticated;

create policy usage_records_select_member on usage_records
  for select to authenticated
  using (app.is_ws_member(workspace_id));
