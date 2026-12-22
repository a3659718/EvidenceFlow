import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { seedTenant, type Tenant } from '../db/fixtures';
import { createTestDatabase, expectRejected, type TestDatabase } from '../db/harness';

/**
 * Workspace tabs hold case and evidence names in their titles, so the row is
 * as sensitive as the content it names and must stay private to one user.
 */
describe('workspace tabs', () => {
  let db: TestDatabase;
  let alice: Tenant;
  let bob: Tenant;

  beforeAll(async () => {
    db = await createTestDatabase();
    alice = await seedTenant(db, 'tabs-alice@example.test', 'alice');
    bob = await seedTenant(db, 'tabs-bob@example.test', 'bob');

    await db.as(
      alice.user,
      `insert into workspace_tabs (user_id, workspace_id, project_id, tabs, active_tab_id)
       values (auth.uid(), $1, $2, $3::jsonb, 't1')`,
      [
        alice.workspaceId,
        alice.projectId,
        JSON.stringify([
          { id: 't1', type: 'case', title: 'Loan repayment claim', href: '/x', pinned: false },
        ]),
      ],
    );
  });

  afterAll(async () => {
    await db?.close();
  });

  it('lets a user read their own row', async () => {
    const rows = await db.as<{ active_tab_id: string }>(
      alice.user,
      'select active_tab_id from workspace_tabs',
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]!.active_tab_id).toBe('t1');
  });

  it('hides it from everyone else', async () => {
    const rows = await db.as(bob.user, 'select id from workspace_tabs');
    expect(rows).toEqual([]);
  });

  it('refuses a row written on another user\u2019s behalf', async () => {
    const message = await expectRejected(() =>
      db.as(
        bob.user,
        `insert into workspace_tabs (user_id, workspace_id, project_id, tabs)
         values ($1, $2, $3, '[]'::jsonb)`,
        [alice.user.id, bob.workspaceId, bob.projectId],
      ),
    );

    expect(message).toMatch(/row-level security|policy/i);
  });

  it('refuses a row pointing at a workspace the user is not in', async () => {
    const message = await expectRejected(() =>
      db.as(
        bob.user,
        `insert into workspace_tabs (user_id, workspace_id, project_id, tabs)
         values (auth.uid(), $1, $2, '[]'::jsonb)`,
        [alice.workspaceId, alice.projectId],
      ),
    );

    expect(message).toMatch(/row-level security|policy/i);
  });

  it('is closed to anonymous requests', async () => {
    const message = await expectRejected(() => db.anon('select id from workspace_tabs'));
    expect(message).toMatch(/permission denied|row-level security/i);
  });
});
