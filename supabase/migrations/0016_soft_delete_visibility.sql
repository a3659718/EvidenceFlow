-- 0016_soft_delete_visibility.sql
-- Makes soft delete possible, and makes a deleted project's contents go away.
-- See docs/DATABASE_SCHEMA.md §6.3.
--
-- `projects_select_member` ends in `deleted_at is null`. PostgreSQL applies a
-- SELECT policy to the **new** row of an UPDATE, not only to rows being read,
-- so `update projects set deleted_at = now()` produced a row the policy would
-- hide and was rejected outright — with or without RETURNING. Soft delete, the
-- one deletion the product offers, could not run at all.
--
-- This is the same lesson as migration 0014 in a different command, and the
-- general form is worth stating: **a policy predicate over a mutable column
-- constrains what an UPDATE may produce, not just what a SELECT may read.**
-- Any column a policy tests is therefore a column the application may be
-- unable to change.
--
-- The fix is the one the product needs anyway. Deletion keeps the rows for a
-- retention window so a mistake is recoverable (docs/SECURITY.md T20), and a
-- window nobody can see into is not a recovery path: the owner keeps sight of
-- a deleted project, everyone else loses it immediately.

-- ---------------------------------------------------------------------------
-- A deleted project is not readable content.
--
-- can_read_project() gates every project-scoped table, so adding the check
-- here removes a deleted project's cases, evidence and documents from every
-- one of them at once. The owner is not exempt: restore the project first,
-- then read it. That keeps "deleted" meaning one thing rather than two.
-- ---------------------------------------------------------------------------
create or replace function app.can_read_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.project_role(p_project_id) is not null
     and exists (
       select 1
         from public.projects p
        where p.id = p_project_id
          and p.deleted_at is null
     );
$$;

comment on function app.can_read_project(uuid) is
  'Membership of a project that has not been deleted. Gates every project-scoped table.';

-- ---------------------------------------------------------------------------
-- The project row itself stays visible to its owner after deletion, so that it
-- can be restored, and so that the UPDATE performing the delete is allowed to
-- produce the row it produces.
-- ---------------------------------------------------------------------------
drop policy if exists projects_select_member on projects;
create policy projects_select_member on projects
  for select to authenticated
  using (
    (
      app.can_read_project(id)
      -- Kept from 0014: an owner can read a project they have just inserted,
      -- which `can_read_project` cannot see inside the same statement.
      or (owner_id = auth.uid() and app.is_ws_member(workspace_id, 'member'))
    )
    and (deleted_at is null or app.project_role(id) = 'owner')
  );
