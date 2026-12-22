import 'server-only';

import { getLocalDatabase } from '@/server/db/local-database';
import { rollbackQuietly, runExclusive } from '@/server/db/connection';
import { serverEnv } from '@/server/env';
import { readUnlockTokens } from '@/server/security/unlock-cookie';

/**
 * Database access.
 *
 * Every read and write goes through one of the helpers below, and only
 * `src/server/**` and `src/app/api/**` may import them (enforced in
 * eslint.config.mjs). `withUser` runs inside a transaction as the
 * `authenticated` role with the caller's claims, so row-level security applies
 * to application queries the same way it applies in the security test suite.
 *
 * None of these may be called from inside another one — see
 * `@/server/db/connection`, which refuses it rather than deadlocking.
 */

export interface DbSession {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** The first row, or null. Does not throw on an empty result. */
  maybeOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
}

export { NestedDatabaseCallError } from '@/server/db/connection';

function sessionFor(run: DbSession['query']): DbSession {
  return {
    query: run,
    async maybeOne(sql, params) {
      const rows = await run(sql, params);
      return (rows[0] as never) ?? null;
    },
  };
}

/**
 * The unlock tokens this request presents, read from its cookies.
 *
 * Collected here rather than passed down from each call site, because a call
 * site that forgot would not fail — a locked project would simply look locked,
 * and the bug would surface as "unlocking does not work" long after the code
 * that caused it. Outside a request (the bootstrap, the seed, a test calling a
 * service directly) there are no cookies and nothing is presented, which is the
 * safe direction to fail in.
 */
async function presentedUnlockTokens(): Promise<string[]> {
  try {
    return await readUnlockTokens();
  } catch {
    return [];
  }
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

  // Read before taking the connection: `cookies()` is async, and holding the
  // queue while waiting on anything but the database starves every other
  // request.
  const unlockTokens = await presentedUnlockTokens();

  return runExclusive(async () => {
    const run: DbSession['query'] = async (sql, params = []) =>
      (await db.query(sql, params)).rows as never;

    await db.exec('begin');
    try {
      await run('select set_config($1, $2, true)', [
        'request.jwt.claims',
        JSON.stringify({ sub: userId, role: 'authenticated' }),
      ]);
      // Read back by app.presented_unlock_tokens(); `true` scopes it to this
      // transaction, so it cannot leak into the next request's queries.
      await run('select set_config($1, $2, true)', [
        'app.unlock_tokens',
        unlockTokens.join(','),
      ]);
      await db.exec('set local role authenticated');

      const result = await fn(sessionFor(run));

      await db.exec('commit');
      return result;
    } catch (error) {
      await rollbackQuietly((sql) => db.exec(sql));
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

  return runExclusive(() =>
    fn(sessionFor(async (sql, params = []) => (await db.query(sql, params)).rows as never)),
  );
}

/**
 * A service-role transaction, for the few writes that must land together — a
 * password hash and the is_locked flag it makes valid, for instance. Without
 * one, a failure between the two statements leaves a project either locked with
 * no way in or unlocked with a live credential nobody is tracking.
 */
export async function withServiceTransaction<T>(
  fn: (db: DbSession) => Promise<T>,
): Promise<T> {
  assertLocalDriver();
  const { db } = await getLocalDatabase();

  return runExclusive(async () => {
    await db.exec('begin');
    try {
      const result = await fn(
        sessionFor(async (sql, params = []) => (await db.query(sql, params)).rows as never),
      );
      await db.exec('commit');
      return result;
    } catch (error) {
      await rollbackQuietly((sql) => db.exec(sql));
      throw error;
    }
  });
}
