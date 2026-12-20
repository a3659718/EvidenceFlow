import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { seedTenant, unlockProject, type Tenant } from '../db/fixtures';
import { createTestDatabase, expectRejected, type TestDatabase } from '../db/harness';

/**
 * Acceptance criterion S3 (docs/ACCEPTANCE_CRITERIA.md §2).
 *
 * The project lock is enforced in the database, not only in the API, so a
 * missing `requireUnlocked()` call in a route handler still cannot return the
 * contents of a locked project (docs/SECURITY.md T2).
 */
describe('project lock', () => {
  let db: TestDatabase;
  let owner: Tenant;

  beforeAll(async () => {
    db = await createTestDatabase();
    owner = await seedTenant(db, 'carol@example.test', 'carol', { locked: true });
  });

  afterAll(async () => {
    await db?.close();
  });

  async function clearUnlockSessions() {
    await db.service('delete from project_unlock_sessions where project_id = $1', [
      owner.projectId,
    ]);
  }

  describe('while locked', () => {
    beforeAll(clearUnlockSessions);

    it('still lists the project itself, so it can be unlocked', async () => {
      const rows = await db.as<{ id: string; is_locked: boolean }>(
        owner.user,
        'select id, is_locked from projects',
      );
      expect(rows).toEqual([{ id: owner.projectId, is_locked: true }]);
    });

    it('hides every content table', async () => {
      for (const table of [
        'cases',
        'evidence',
        'documents',
        'document_pages',
        'document_chunks',
        'document_embeddings',
        'entities',
        'ai_chat_sessions',
      ]) {
        const rows = await db.as(owner.user, `select 1 from ${table}`);
        expect(rows, `${table} readable while locked`).toEqual([]);
      }
    });

    it('refuses writes', async () => {
      const message = await expectRejected(() =>
        db.as(
          owner.user,
          `insert into cases (workspace_id, project_id, name)
           values ($1, $2, 'while locked')`,
          [owner.workspaceId, owner.projectId],
        ),
      );
      expect(message).toMatch(/row-level security|policy/i);
    });

    it('returns nothing from the search functions', async () => {
      const rows = await db.as(
        owner.user,
        'select chunk_id from app.search_chunks_fulltext($1::uuid[], $2, 10)',
        [[owner.projectId], 'confidential'],
      );
      expect(rows).toEqual([]);
    });
  });

  describe('with a live unlock session', () => {
    beforeAll(async () => {
      await clearUnlockSessions();
      await unlockProject(db, owner, 60);
    });

    it('reveals the project contents', async () => {
      const evidence = await db.as<{ id: string }>(owner.user, 'select id from evidence');
      expect(evidence.map((r) => r.id)).toEqual([owner.evidenceId]);
    });

    it('allows writes again', async () => {
      const rows = await db.as<{ id: string }>(
        owner.user,
        `insert into cases (workspace_id, project_id, name)
         values ($1, $2, 'after unlock') returning id`,
        [owner.workspaceId, owner.projectId],
      );
      expect(rows).toHaveLength(1);
    });
  });

  describe('session validity', () => {
    it('ignores an expired session', async () => {
      await clearUnlockSessions();
      await db.service(
        `insert into project_unlock_sessions (project_id, user_id, token_hash, expires_at)
         values ($1, $2, 'hash', now() - interval '1 minute')`,
        [owner.projectId, owner.user.id],
      );

      const rows = await db.as(owner.user, 'select id from evidence');
      expect(rows).toEqual([]);
    });

    it('ignores a revoked session', async () => {
      await clearUnlockSessions();
      await db.service(
        `insert into project_unlock_sessions (project_id, user_id, token_hash, expires_at, revoked_at)
         values ($1, $2, 'hash', now() + interval '1 hour', now())`,
        [owner.projectId, owner.user.id],
      );

      const rows = await db.as(owner.user, 'select id from evidence');
      expect(rows).toEqual([]);
    });

    it('does not let one user ride another user\u2019s unlock', async () => {
      await clearUnlockSessions();
      const colleague = await db.createUser('dave@example.test');
      await db.service(
        `insert into project_members (project_id, workspace_id, user_id, role)
         values ($1, $2, $3, 'editor')`,
        [owner.projectId, owner.workspaceId, colleague.id],
      );

      // The owner unlocks; the colleague has not.
      await unlockProject(db, owner, 60);

      const ownerRows = await db.as(owner.user, 'select id from evidence');
      const colleagueRows = await db.as(colleague, 'select id from evidence');

      expect(ownerRows).toHaveLength(1);
      expect(colleagueRows).toEqual([]);
    });
  });
});
