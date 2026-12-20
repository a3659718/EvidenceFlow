/**
 * Project creation under RLS.
 *
 * Regression suite for migration 0014: `insert ... returning` applies the
 * SELECT policy to the new row, which the original policy could not satisfy
 * because it re-read the table through a STABLE function. These tests insert
 * as the `authenticated` role rather than as the service role, which is how
 * the bug escaped the first isolation suite.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTestDatabase, expectRejected, type TestDatabase, type TestUser } from '../db/harness';

let db: TestDatabase;
let alice: TestUser;
let mallory: TestUser;

beforeAll(async () => {
  db = await createTestDatabase();
  alice = await db.createUser('alice.create@example.test');
  mallory = await db.createUser('mallory.create@example.test');
}, 180_000);

afterAll(async () => {
  await db.close();
});

describe('insert into projects', () => {
  it('returns the new row to its creator', async () => {
    const rows = await db.as<{ id: string; name: string }>(
      alice,
      `insert into projects (workspace_id, name, owner_id, created_by)
       values ($1, 'Returning works', auth.uid(), auth.uid())
       returning id, name`,
      [alice.workspaceId],
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]!.name).toBe('Returning works');
  });

  it('refuses a workspace the caller does not belong to', async () => {
    const message = await expectRejected(() =>
      db.as(
        mallory,
        `insert into projects (workspace_id, name, owner_id, created_by)
         values ($1, 'Not mine', auth.uid(), auth.uid())
         returning id`,
        [alice.workspaceId],
      ),
    );

    expect(message).toMatch(/row-level security/i);
  });

  it('refuses to create a project owned by somebody else', async () => {
    const message = await expectRejected(() =>
      db.as(
        alice,
        `insert into projects (workspace_id, name, owner_id, created_by)
         values ($1, 'Owned by Mallory', $2, auth.uid())
         returning id`,
        [alice.workspaceId, mallory.id],
      ),
    );

    expect(message).toMatch(/row-level security/i);
  });

  it('does not show the new project to an unrelated account', async () => {
    const [created] = await db.as<{ id: string }>(
      alice,
      `insert into projects (workspace_id, name, owner_id, created_by)
       values ($1, 'Private to Alice', auth.uid(), auth.uid())
       returning id`,
      [alice.workspaceId],
    );

    const seen = await db.as(mallory, 'select id from projects where id = $1', [
      created!.id,
    ]);

    expect(seen).toEqual([]);
  });

  it('stops showing the project once the owner leaves the workspace', async () => {
    // The 0014 disjunct is scoped to current workspace membership, so losing
    // membership must also lose the project row — not just its contents.
    const [created] = await db.as<{ id: string }>(
      alice,
      `insert into projects (workspace_id, name, owner_id, created_by)
       values ($1, 'Leaving soon', auth.uid(), auth.uid())
       returning id`,
      [alice.workspaceId],
    );

    const before = await db.as(alice, 'select id from projects where id = $1', [created!.id]);
    expect(before).toHaveLength(1);

    await db.service('delete from workspace_members where workspace_id = $1 and user_id = $2', [
      alice.workspaceId,
      alice.id,
    ]);

    try {
      const after = await db.as(alice, 'select id from projects where id = $1', [created!.id]);
      expect(after).toEqual([]);
    } finally {
      await db.service(
        `insert into workspace_members (workspace_id, user_id, role, joined_at)
         values ($1, $2, 'owner', now())`,
        [alice.workspaceId, alice.id],
      );
    }
  });
});
