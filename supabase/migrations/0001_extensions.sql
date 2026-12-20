-- 0001_extensions.sql
-- Extensions, shared schemas and shared types.
-- See docs/DATABASE_SCHEMA.md §1.

-- Extensions live in their own schema and every reference to them is schema
-- qualified. Without this, the same migration resolves differently depending on
-- where a given deployment happens to have installed pgvector, and functions
-- hardened with `set search_path = ''` cannot see the operators at all.
create schema if not exists extensions;

do $$
declare
  v_schema text;
begin
  foreach v_schema in array array['vector', 'pg_trgm'] loop
    -- v_schema holds the extension name on this pass; reused below for its schema.
    if not exists (select 1 from pg_extension where extname = v_schema) then
      execute format('create extension %I with schema extensions', v_schema);
    elsif (select n.nspname
             from pg_extension e
             join pg_namespace n on n.oid = e.extnamespace
            where e.extname = v_schema) <> 'extensions' then
      execute format('alter extension %I set schema extensions', v_schema);
    end if;
  end loop;
end
$$;

-- Helper functions used by RLS policies live in their own schema so that the
-- public schema holds data only.
create schema if not exists app;

grant usage on schema app to authenticated, anon, service_role;
grant usage on schema extensions to authenticated, anon, service_role;

-- Marks a column as holding text extracted from an uploaded document.
-- Content of this type is untrusted input (docs/SECURITY.md T5, T10): it must
-- never be interpolated into SQL, rendered as HTML, or treated as instructions
-- when passed to a language model.
do $$
begin
  if not exists (
    select 1 from pg_type t
      join pg_namespace n on n.oid = t.typnamespace
     where t.typname = 'content_text' and n.nspname = 'public'
  ) then
    create domain public.content_text as text;
  end if;
end
$$;

-- Keeps updated_at honest without relying on application code.
create or replace function app.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
