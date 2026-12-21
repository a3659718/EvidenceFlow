/**
 * In-process PostgreSQL for the RLS test suite.
 *
 * These tests run the real migrations against a real PostgreSQL engine (PGlite)
 * and then query it as the `authenticated` role, so they exercise the policies
 * themselves rather than the application code that normally sits in front of
 * them. No Docker and no cloud project required, which is what lets the
 * isolation tests run on every commit.
 *
 * What this does NOT cover: Supabase Auth, Storage policies and signed URLs.
 * Those need a real project and are verified separately (docs/KNOWN_ISSUES.md).
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { vector } from '@electric-sql/pglite-pgvector';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const MIGRATIONS_DIR = path.join(REPO_ROOT, 'supabase', 'migrations');
const AUTH_SHIM = path.join(REPO_ROOT, 'supabase', 'local', 'auth-shim.sql');

export interface AsOptions {
  /**
   * Raw unlock tokens this simulated request presents, as the unlock cookies
   * would. A locked project stays locked without the token that matches its
   * session row (migration 0015).
   */
  unlockTokens?: string[];
}

export interface TestUser {
  id: string;
  email: string;
  workspaceId: string;
}

export interface TestDatabase {
  /** Runs as the owning superuser: RLS does not apply. Use for fixtures. */
  service<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Runs one statement as `authenticated` with this user's JWT claims. */
  as<T = Record<string, unknown>>(
    user: TestUser | string,
    sql: string,
    params?: unknown[],
    options?: AsOptions,
  ): Promise<T[]>;
  /** Runs one statement as the unauthenticated `anon` role. */
  anon<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Creates an auth user, which triggers profile and workspace creation. */
  createUser(email: string): Promise<TestUser>;
  close(): Promise<void>;
}

async function readMigrations(): Promise<{ name: string; sql: string }[]> {
  const files = (await readdir(MIGRATIONS_DIR))
    .filter((f) => f.endsWith('.sql'))
    .sort();

  return Promise.all(
    files.map(async (name) => ({
      name,
      sql: await readFile(path.join(MIGRATIONS_DIR, name), 'utf8'),
    })),
  );
}

export async function createTestDatabase(): Promise<TestDatabase> {
  const db = await PGlite.create({
    extensions: { vector, pg_trgm },
  });

  await db.exec(await readFile(AUTH_SHIM, 'utf8'));

  for (const migration of await readMigrations()) {
    try {
      await db.exec(migration.sql);
    } catch (error) {
      throw new Error(
        `Migration ${migration.name} failed: ${(error as Error).message}`,
      );
    }
  }

  /**
   * Each call runs in its own transaction with `set local`, so the role and the
   * claims never leak into the next query. A statement rejected by RLS aborts
   * its transaction — that is why every call gets a fresh one.
   */
  async function runAs<T>(
    role: 'authenticated' | 'anon',
    claims: Record<string, unknown> | null,
    sql: string,
    params: unknown[],
    options: AsOptions = {},
  ): Promise<T[]> {
    await db.exec('begin');
    try {
      await db.query('select set_config($1, $2, true)', [
        'request.jwt.claims',
        claims ? JSON.stringify(claims) : '',
      ]);
      await db.query('select set_config($1, $2, true)', [
        'app.unlock_tokens',
        (options.unlockTokens ?? []).join(','),
      ]);
      await db.exec(`set local role ${role}`);
      const result = await db.query<T>(sql, params);
      await db.exec('commit');
      return result.rows;
    } catch (error) {
      await db.exec('rollback');
      throw error;
    }
  }

  return {
    async service<T>(sql: string, params: unknown[] = []) {
      const result = await db.query<T>(sql, params);
      return result.rows;
    },

    async as<T>(
      user: TestUser | string,
      sql: string,
      params: unknown[] = [],
      options: AsOptions = {},
    ) {
      const id = typeof user === 'string' ? user : user.id;
      return runAs<T>(
        'authenticated',
        { sub: id, role: 'authenticated' },
        sql,
        params,
        options,
      );
    },

    async anon<T>(sql: string, params: unknown[] = []) {
      return runAs<T>('anon', null, sql, params);
    },

    async createUser(email: string): Promise<TestUser> {
      const inserted = await db.query<{ id: string }>(
        'insert into auth.users (email) values ($1) returning id',
        [email],
      );
      const id = inserted.rows[0]!.id;

      const workspace = await db.query<{ id: string }>(
        'select id from workspaces where owner_id = $1',
        [id],
      );

      return { id, email, workspaceId: workspace.rows[0]!.id };
    },

    async close() {
      await db.close();
    },
  };
}

/** Asserts a statement is rejected outright (permission denied, not zero rows). */
export async function expectRejected(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('Expected the statement to be rejected, but it succeeded.');
}
