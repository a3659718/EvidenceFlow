import 'server-only';

import { mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { vector } from '@electric-sql/pglite-pgvector';

import { serverEnv } from '@/server/env';

/**
 * The local data driver.
 *
 * PGlite is a real PostgreSQL compiled to WebAssembly and run inside this Node
 * process. It applies the same migrations as the hosted database, so the
 * schema, the RLS policies and the lock helpers are the real ones — queries
 * here run as the `authenticated` role with JWT claims set per transaction,
 * exactly as they would through Supabase.
 *
 * What this driver does NOT provide: authentication. Supabase Auth issues the
 * JWT in the hosted deployment; here the claims are assembled from a single
 * bootstrapped local identity (src/server/auth/identity.ts). Authorization is
 * genuinely enforced; proving who you are is not (docs/KNOWN_ISSUES.md K9).
 */

const REPO_ROOT = process.cwd();
const MIGRATIONS_DIR = path.join(REPO_ROOT, 'supabase', 'migrations');
const AUTH_SHIM = path.join(REPO_ROOT, 'supabase', 'local', 'auth-shim.sql');
const SEED = path.join(REPO_ROOT, 'supabase', 'seed.sql');

export interface LocalBootstrap {
  db: PGlite;
  userId: string;
}

/**
 * Next.js reloads server modules on edit, so the handle is parked on
 * globalThis. Without this each reload would open a second PGlite instance
 * against the same data directory.
 */
const GLOBAL_KEY = Symbol.for('evidenceflow.local-database');

type GlobalWithDb = typeof globalThis & {
  [GLOBAL_KEY]?: Promise<LocalBootstrap>;
};

const globalRef = globalThis as GlobalWithDb;

export function getLocalDatabase(): Promise<LocalBootstrap> {
  // A failed bootstrap must not be cached: otherwise one bad start (a missing
  // directory, a migration error) would keep failing until the server is
  // restarted, even after the cause is fixed.
  globalRef[GLOBAL_KEY] ??= bootstrap().catch((error: unknown) => {
    delete globalRef[GLOBAL_KEY];
    throw error;
  });

  return globalRef[GLOBAL_KEY];
}

async function bootstrap(): Promise<LocalBootstrap> {
  const env = serverEnv();
  // `memory://` keeps the whole database in RAM, which the integration tests
  // use so they never touch the developer's data directory.
  const dataDir = env.EF_LOCAL_DATA_DIR.startsWith('memory://')
    ? env.EF_LOCAL_DATA_DIR
    : // The path is configuration, so the bundler cannot see where it points
      // and would otherwise trace the whole project into the server output.
      // The local driver runs from a checkout by design (Mode C), where the
      // migration and seed files it reads are already present.
      path.resolve(/*turbopackIgnore: true*/ REPO_ROOT, env.EF_LOCAL_DATA_DIR);

  // PGlite creates its own data directory but not the parents above it.
  if (!dataDir.startsWith('memory://')) {
    await mkdir(dataDir, { recursive: true });
  }

  const db = await PGlite.create({
    dataDir,
    extensions: { vector, pg_trgm },
  });

  await db.exec(`
    create table if not exists public.ef_local_migrations (
      name text primary key,
      applied_at timestamptz not null default now()
    );
  `);

  // Idempotent by construction, and re-applied on every boot so that a shim
  // change does not require throwing the data directory away.
  await db.exec(await readFile(AUTH_SHIM, 'utf8'));

  const applied = await db.query<{ name: string }>(
    'select name from public.ef_local_migrations',
  );
  const appliedNames = new Set(applied.rows.map((row) => row.name));

  const files = (await readdir(MIGRATIONS_DIR))
    .filter((file) => file.endsWith('.sql'))
    .sort();

  for (const name of files) {
    if (appliedNames.has(name)) continue;

    const sql = await readFile(path.join(MIGRATIONS_DIR, name), 'utf8');
    try {
      await db.exec(sql);
    } catch (error) {
      throw new Error(`Migration ${name} failed: ${(error as Error).message}`);
    }
    await db.query('insert into public.ef_local_migrations (name) values ($1)', [
      name,
    ]);
  }

  const userId = await ensureLocalUser(db, env.EF_LOCAL_USER_EMAIL, env.EF_LOCAL_USER_NAME);

  if (env.EF_LOCAL_SEED) {
    await seedIfEmpty(db);
  }

  return { db, userId };
}

/**
 * Creates the stand-in auth user on first boot. The `auth.users` insert fires
 * the same trigger the hosted database uses, so the profile and the Personal
 * Workspace are created by production code rather than by this function.
 */
async function ensureLocalUser(
  db: PGlite,
  email: string,
  displayName: string,
): Promise<string> {
  const existing = await db.query<{ id: string }>(
    'select id from auth.users where email = $1',
    [email],
  );

  if (existing.rows[0]) return existing.rows[0].id;

  const inserted = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data)
     values ($1, jsonb_build_object('display_name', $2::text))
     returning id`,
    [email, displayName],
  );

  return inserted.rows[0]!.id;
}

/** Loads the fictional example project, but only into an empty database. */
async function seedIfEmpty(db: PGlite): Promise<void> {
  const count = await db.query<{ n: number }>('select count(*)::int as n from projects');

  if ((count.rows[0]?.n ?? 0) > 0) return;

  await db.exec(await readFile(SEED, 'utf8'));
}
