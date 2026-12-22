import 'server-only';

import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * The single connection, and the queue in front of it.
 *
 * PGlite is one connection, so two overlapping requests would interleave the
 * statements of two different transactions. Work is therefore serialized: each
 * unit waits for the one before it.
 *
 * Separated from the session helpers because this is where the only way to
 * stop the whole server lives, and it deserves to be read on its own.
 */

/**
 * Marks the async context of a unit of work that already holds the connection.
 *
 * `AsyncLocalStorage` rather than a module-level flag: a flag cannot tell
 * "called from inside the running unit's callback" from "called by another
 * request while that unit happens to be in flight", and the second is normal.
 * The store follows the await chain, so only genuine nesting sees it.
 */
const holdingConnection = new AsyncLocalStorage<true>();

export class NestedDatabaseCallError extends Error {
  constructor() {
    super(
      'Nested database call: withUser/withService/withServiceTransaction cannot be ' +
        'called from inside another one. The second call waits for a queue position ' +
        'that only the first can release, which deadlocks the connection for every ' +
        'later request too. Read what you need before opening the transaction, or ' +
        'use the `db` handle the callback was given.',
    );
    this.name = 'NestedDatabaseCallError';
  }
}

/**
 * Queues one unit of work on the connection.
 *
 * The queue is a promise chain rather than an array: `tail` always resolves
 * once the previous unit has finished, whether it succeeded or threw, so one
 * failure cannot stall everything behind it.
 */
let tail: Promise<unknown> = Promise.resolve();

export function runExclusive<T>(work: () => Promise<T>): Promise<T> {
  if (holdingConnection.getStore()) {
    // Thrown here, synchronously, rather than queued: queueing it is exactly
    // the deadlock this guards against.
    return Promise.reject(new NestedDatabaseCallError());
  }

  const result = tail.then(
    () => holdingConnection.run(true, work),
    () => holdingConnection.run(true, work),
  );

  tail = result.catch(() => undefined);
  return result;
}

/**
 * Ends a transaction, keeping whatever error got us here.
 *
 * A failing ROLLBACK would otherwise replace the real cause — "relation does
 * not exist" becomes something about the connection — and the actual bug
 * becomes much harder to find.
 */
export async function rollbackQuietly(
  exec: (sql: string) => Promise<unknown>,
): Promise<void> {
  try {
    await exec('rollback');
  } catch (rollbackError) {
    console.error('Rollback failed after an error; reporting the original.', rollbackError);
  }
}
