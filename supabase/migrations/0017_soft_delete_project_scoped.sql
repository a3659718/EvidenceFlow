-- 0017_soft_delete_project_scoped.sql
-- Makes soft delete possible on every project-scoped table (M7).
-- See docs/DATABASE_SCHEMA.md §6.4.
--
-- The third appearance of one mistake. Migration 0014 found it on INSERT with
-- RETURNING, 0016 found it on UPDATE of `projects`, and this is the generated
-- form of it: the policy loop in 0012 ends every SELECT predicate with
-- `deleted_at is null`, and PostgreSQL applies a SELECT policy to the **new**
-- row of an UPDATE. So `update annotations set deleted_at = now()` produces a
-- row the policy would hide, and is rejected — on all 29 project-scoped
-- tables at once. Deleting a highlight, a case or a piece of evidence could
-- not work.
--
-- The rule worth remembering, now stated in the schema document:
--
--   A policy predicate over a mutable column constrains what an UPDATE may
--   produce, not only what a SELECT may read.
--
-- The fix matches 0016: a soft-deleted row stays visible to whoever may write
-- the project, and disappears for everyone else. Writers are the people who
-- could have deleted it, and the ones who will need it back. Every application
-- query already filters `deleted_at is null` of its own accord, so nothing
-- starts showing deleted content.

do $$
declare
  t text;
  project_scoped text[] := array[
    'cases',
    'evidence',
    'documents',
    'document_versions',
    'document_pages',
    'document_chunks',
    'annotations',
    'entities',
    'relationships',
    'events',
    'claims',
    'analysis_jobs',
    'analysis_results',
    'analysis_findings',
    'ai_chat_sessions',
    'investigation_tasks',
    'reports'
  ];
begin
  foreach t in array project_scoped loop
    -- Only tables that actually carry the column; the array above is the
    -- subset of the 0012 list that has one.
    if exists (
      select 1
        from information_schema.columns c
       where c.table_schema = 'public'
         and c.table_name = t
         and c.column_name = 'deleted_at'
    ) then
      execute format('drop policy if exists %I on public.%I', t || '_select', t);
      execute format(
        'create policy %I on public.%I for select to authenticated
           using (app.can_access_project(project_id)
                  and (deleted_at is null or app.can_write_project(project_id)))',
        t || '_select', t);
    end if;
  end loop;
end
$$;
