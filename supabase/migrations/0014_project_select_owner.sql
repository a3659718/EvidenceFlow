-- 0014_project_select_owner.sql
--
-- Fixes `insert into projects ... returning id` being rejected by RLS.
--
-- PostgreSQL applies the SELECT policy to the new row when an INSERT has a
-- RETURNING clause. The SELECT policy went through app.can_read_project(id),
-- which is STABLE and so reads the snapshot taken at the start of the
-- statement: the row being inserted by that very statement is not visible to
-- it, app.project_role() returned null, and the insert failed with
-- "new row violates row-level security policy".
--
-- The fix adds one disjunct that does not need to re-read the table: you may
-- read a project you own while you are still a member of its workspace. That
-- is exactly the condition the INSERT policy already enforces, so this grants
-- no access that an insert did not already imply. Project *contents* are
-- unaffected — they go through app.can_access_project(), which is untouched,
-- so a removed member still cannot read cases, evidence or documents.
--
-- This matters beyond the local driver: PostgREST (Supabase) adds RETURNING to
-- every insert, so project creation would fail there too.

drop policy if exists projects_select_member on projects;

create policy projects_select_member on projects
  for select to authenticated
  using (
    (
      app.can_read_project(id)
      or (owner_id = auth.uid() and app.is_ws_member(workspace_id, 'member'))
    )
    and deleted_at is null
  );
