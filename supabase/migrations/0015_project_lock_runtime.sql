-- 0015_project_lock_runtime.sql
-- Makes the project lock a real check rather than a flag (M4).
-- See docs/SECURITY.md §3.2 and docs/DATABASE_SCHEMA.md §6.2.
--
-- M2a created the lock's tables and a first version of app.is_project_unlocked
-- that asked only "does a live unlock session row exist for this user?". Two
-- things were missing, and both of them are the kind of gap that makes a lock
-- look like it works while it does not:
--
--   1. Nothing had to be presented. A session row in the database was itself
--      sufficient, so the browser's unlock cookie was decoration: clear it, and
--      the project stayed open. The cookie is now the credential and the row is
--      only its record.
--
--   2. projects.idle_lock_minutes was never read, so "lock after 15 idle
--      minutes" was a column, not a behaviour.
--
-- Both checks live here, in the function the RLS policies call, rather than in
-- the request handlers — a missing guard in src/server then costs a clear error
-- message instead of access to a locked project (docs/SECURITY.md T2).

-- ---------------------------------------------------------------------------
-- The tokens this request presented.
--
-- The server puts the raw cookie values into app.unlock_tokens, comma
-- separated, for the length of one transaction; this returns their SHA-256
-- hashes, which is what project_unlock_sessions stores.
--
-- Hashing here, rather than in the application, is deliberate: it keeps the
-- stored token_hash a verifier instead of a credential. Someone who obtains a
-- database dump, or who finds a way to read the column that the grants in 0012
-- withhold, still cannot unlock anything with it — the same reason passwords
-- are stored hashed. The cost is that the raw token appears as a query
-- parameter, so it must never be written to the application log
-- (docs/SECURITY.md T11).
--
-- sha256() is in pg_catalog from PostgreSQL 14 on, so this needs no extension.
-- ---------------------------------------------------------------------------
create or replace function app.presented_unlock_tokens()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select array_agg(encode(pg_catalog.sha256(pg_catalog.convert_to(t, 'utf8')), 'hex'))
        from pg_catalog.unnest(
               -- current_setting(..., true) is null when unset, and
               -- string_to_array(null, ',') is null, so unnest yields no rows.
               pg_catalog.string_to_array(
                 pg_catalog.current_setting('app.unlock_tokens', true),
                 ','
               )
             ) as t
       where pg_catalog.length(t) > 0
    ),
    array[]::text[]
  );
$$;

comment on function app.presented_unlock_tokens() is
  'SHA-256 hashes of the unlock tokens the current request presented. Empty when none.';

-- ---------------------------------------------------------------------------
-- An unlocked project, for this request.
--
-- Unlocked means: the project is not locked at all, or this user holds a
-- session that has not been revoked, has not reached its absolute expiry, has
-- been used within the project's idle window, and whose token this request
-- actually presented.
-- ---------------------------------------------------------------------------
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
        join public.projects p on p.id = s.project_id
       where s.project_id = p_project_id
         and s.user_id = auth.uid()
         and s.revoked_at is null
         and s.expires_at > now()
         and s.last_active_at > now() - make_interval(mins => p.idle_lock_minutes)
         and s.token_hash = any (app.presented_unlock_tokens())
    )
  end;
$$;

comment on function app.is_project_unlocked(uuid) is
  'True when the caller may see a project''s contents: unlocked, or holding a live presented unlock session.';

-- ---------------------------------------------------------------------------
-- Keeping is_locked and project_passwords in step.
--
-- A project marked locked with no password row would be permanently
-- unopenable, and a stale hash left behind after unlocking is a credential
-- nobody is watching. The server does both halves in one transaction; this
-- trigger is the backstop for anything that does not.
-- ---------------------------------------------------------------------------
create or replace function app.assert_lock_has_password()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_locked and not exists (
    select 1 from public.project_passwords pw where pw.project_id = new.id
  ) then
    raise exception 'project % cannot be locked without a password', new.id
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists projects_lock_requires_password on projects;
create constraint trigger projects_lock_requires_password
  after insert or update of is_locked on projects
  deferrable initially deferred
  for each row execute function app.assert_lock_has_password();

-- Revoking every session for a project is the "lock now" action, and it also
-- runs on a password change: whoever knew the old password should not keep an
-- open window (docs/SECURITY.md §3.2).
create or replace function app.revoke_unlock_sessions(
  p_project_id uuid,
  p_reason text,
  p_user_id uuid default null
)
returns int
language sql
security definer
set search_path = ''
as $$
  with revoked as (
    update public.project_unlock_sessions
       set revoked_at = now(), revoke_reason = p_reason
     where project_id = p_project_id
       and revoked_at is null
       and (p_user_id is null or user_id = p_user_id)
    returning 1
  )
  select count(*)::int from revoked;
$$;

-- Not granted to authenticated: locking is a server action behind a guard, not
-- something a session may call directly.
revoke all on function app.revoke_unlock_sessions(uuid, text, uuid) from authenticated, anon;
