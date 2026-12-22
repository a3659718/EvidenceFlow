import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { seedTenant, type Tenant } from '../db/fixtures';
import { createTestDatabase, type TestDatabase } from '../db/harness';

/**
 * Soft delete, under the policies (migration 0016).
 *
 * The first test here is a regression for a bug that made deletion impossible:
 * `projects_select_member` ended in `deleted_at is null`, and PostgreSQL
 * applies a SELECT policy to the **new** row of an UPDATE, so setting
 * `deleted_at` produced a row the policy would hide and was rejected. It
 * failed with or without RETURNING, which is what distinguishes it from the
 * bug migration 0014 fixed.
 */
describe('soft delete', () => {
  let db: TestDatabase;
  let owner: Tenant;
  let colleagueId: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    owner = await seedTenant(db, 'erin@example.test', 'erin');

    const colleague = await db.createUser('frank@example.test');
    colleagueId = colleague.id;
    await db.service(
      `insert into project_members (project_id, workspace_id, user_id, role)
       values ($1, $2, $3, 'editor')`,
      [owner.projectId, owner.workspaceId, colleague.id],
    );
  });

  afterAll(async () => {
    await db?.close();
  });

  beforeEach(async () => {
    await db.service('update projects set deleted_at = null where id = $1', [
      owner.projectId,
    ]);
  });

  it('lets the owner delete their own project', async () => {
    const rows = await db.as<{ id: string }>(
      owner.user,
      'update projects set deleted_at = now() where id = $1 returning id',
      [owner.projectId],
    );

    expect(rows).toHaveLength(1);
  });

  /**
   * An UPDATE whose rows fail the policy's USING clause is not an error: the
   * rows are simply not visible to it, so nothing happens. That is why
   * `softDeleteProject` reports NOT_FOUND on an empty result rather than
   * assuming success — a silent no-op is the shape this failure takes.
   */
  it('does nothing for a member who is not an owner', async () => {
    const affected = await db.as<{ id: string }>(
      colleagueId,
      'update projects set deleted_at = now() where id = $1 returning id',
      [owner.projectId],
    );
    expect(affected).toEqual([]);

    const [project] = await db.service<{ deleted_at: string | null }>(
      'select deleted_at from projects where id = $1',
      [owner.projectId],
    );
    expect(project!.deleted_at).toBeNull();
  });

  /**
   * The same mistake, in its generated form. The policy loop in 0012 ended
   * every project-scoped SELECT predicate with `deleted_at is null`, so an
   * UPDATE that set it produced a row the policy would hide — on all 29
   * tables at once. Deleting a highlight, a case or a piece of evidence was
   * impossible (migration 0017).
   */
  describe('soft delete on project-scoped tables', () => {
    const tables = ['cases', 'evidence', 'annotations', 'entities'] as const;

    it('is allowed for someone who may write the project', async () => {
      for (const table of tables) {
        await db.service(`update ${table} set deleted_at = null where project_id = $1`, [
          owner.projectId,
        ]);

        const affected = await db.as<{ id: string }>(
          owner.user,
          `update ${table} set deleted_at = now() where project_id = $1 returning id`,
          [owner.projectId],
        );

        // Some fixtures have no row in a given table; what matters is that the
        // statement is not rejected.
        expect(Array.isArray(affected), `${table} rejected the soft delete`).toBe(true);

        await db.service(`update ${table} set deleted_at = null where project_id = $1`, [
          owner.projectId,
        ]);
      }
    });

    it('hides the deleted row from a reader who cannot write', async () => {
      await db.service(
        `update project_members set role = 'viewer' where project_id = $1 and user_id = $2`,
        [owner.projectId, colleagueId],
      );
      await db.service('update evidence set deleted_at = now() where project_id = $1', [
        owner.projectId,
      ]);

      const asViewer = await db.as(colleagueId, 'select id from evidence');
      expect(asViewer).toEqual([]);

      // The owner can still see it, which is what makes a recovery window real.
      const asOwner = await db.as(owner.user, 'select id from evidence');
      expect(asOwner).toHaveLength(1);

      await db.service('update evidence set deleted_at = null where project_id = $1', [
        owner.projectId,
      ]);
      await db.service(
        `update project_members set role = 'editor' where project_id = $1 and user_id = $2`,
        [owner.projectId, colleagueId],
      );
    });
  });

  describe('once deleted', () => {
    beforeEach(async () => {
      await db.service('update projects set deleted_at = now() where id = $1', [
        owner.projectId,
      ]);
    });

    /** Otherwise the retention window is a promise nobody can act on. */
    it('stays visible to its owner, so it can be restored', async () => {
      const rows = await db.as<{ id: string }>(
        owner.user,
        'select id from projects where id = $1',
        [owner.projectId],
      );

      expect(rows).toHaveLength(1);
    });

    it('disappears for every other member', async () => {
      const rows = await db.as(colleagueId, 'select id from projects');
      expect(rows).toEqual([]);
    });

    it('takes its contents with it, for the owner too', async () => {
      for (const table of ['cases', 'evidence', 'documents', 'document_chunks', 'entities']) {
        const ownerRows = await db.as(owner.user, `select 1 from ${table}`);
        const colleagueRows = await db.as(colleagueId, `select 1 from ${table}`);

        expect(ownerRows, `${table} readable after delete`).toEqual([]);
        expect(colleagueRows, `${table} readable after delete`).toEqual([]);
      }
    });

    it('gives the contents back when the project is restored', async () => {
      await db.as(owner.user, 'update projects set deleted_at = null where id = $1', [
        owner.projectId,
      ]);

      const evidence = await db.as<{ id: string }>(owner.user, 'select id from evidence');
      expect(evidence.map((row) => row.id)).toEqual([owner.evidenceId]);
    });
  });
});
