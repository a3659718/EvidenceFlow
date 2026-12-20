import 'server-only';

import { serverEnv } from '@/server/env';
import { getLocalDatabase } from '@/server/db/local-database';

/**
 * Database access.
 *
 * Every read and write goes through one of the two helpers below, and only
 * `src/server/**` and `src/app/api/**` may import them (enforced in
 * eslint.config.mjs). `withUser` runs inside a transaction as the
 * `authenticated` role with the caller's claims, so row-level security applies
 * to application queries the same way it applies in the security test suite.
 */

export interface DbSession {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** The first row, or null. Does not throw on an empty result. */
  maybeOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
}

/**
 * PGlite is a single connection, so overlapping requests would otherwise
 * interleave statements from different transactions. Work is serialized here;
 * the hosted driver will use a pool instead and can drop this.
 */
let tail: Promise<unknown> = Promise.resolve();

function serialize<T>(work: () => Promise<T>): Promise<T> {
  const result = tail.then(work, work);
  tail = result.catch(() => undefined);
  return result;
}

function sessionFor(run: DbSession['query']): DbSession {
  return {
    query: run,
    async maybeOne(sql, params) {
      const rows = await run(sql, params);
      return (rows[0] as never) ?? null;
    },
  };
}

function assertLocalDriver(): void {
  if (serverEnv().EF_DATA_DRIVER !== 'local') {
    throw new Error(
      'Only the local data driver is implemented. The Supabase driver needs a ' +
        'project URL and keys and is tracked as M2b — see docs/ROADMAP.md.',
    );
  }
}

/**
 * Runs `fn` as the given user, under RLS, in one transaction. A statement the
 * policies reject aborts the transaction, which is why each call gets its own.
 */
export async function withUser<T>(
  userId: string,
  fn: (db: DbSession) => Promise<T>,
): Promise<T> {
  assertLocalDriver();
  const { db } = await getLocalDatabase();

  return serialize(async () => {
    await db.exec('begin');
    try {
      await db.query('select set_config($1, $2, true)', [
        'request.jwt.claims',
        JSON.stringify({ sub: userId, role: 'authenticated' }),
      ]);
      await db.exec('set local role authenticated');

      const result = await fn(
        sessionFor(async (sql, params = []) => (await db.query(sql, params)).rows as never),
      );

      await db.exec('commit');
      return result;
    } catch (error) {
      await db.exec('rollback');
      throw error;
    }
  });
}

/**
 * Runs `fn` with row-level security bypassed.
 *
 * Only for work that genuinely cannot be scoped to one user: password hash
 * verification, unlock-session bookkeeping, and the bootstrap. Never reachable
 * from a request handler without a guard in front of it.
 */
export async function withService<T>(fn: (db: DbSession) => Promise<T>): Promise<T> {
  assertLocalDriver();
  const { db } = await getLocalDatabase();

  return serialize(() =>
    fn(sessionFor(async (sql, params = []) => (await db.query(sql, params)).rows as never)),
  );
}
