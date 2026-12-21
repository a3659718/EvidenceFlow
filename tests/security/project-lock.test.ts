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
    let token: string;

    beforeAll(async () => {
      await clearUnlockSessions();
      token = await unlockProject(db, owner, 60);
    });

    it('reveals the project contents', async () => {
      const evidence = await db.as<{ id: string }>(
        owner.user,
        'select id from evidence',
        [],
        { unlockTokens: [token] },
      );
      expect(evidence.map((r) => r.id)).toEqual([owner.evidenceId]);
    });

    it('allows writes again', async () => {
      const rows = await db.as<{ id: string }>(
        owner.user,
        `insert into cases (workspace_id, project_id, name)
         values ($1, $2, 'after unlock') returning id`,
        [owner.workspaceId, owner.projectId],
        { unlockTokens: [token] },
      );
      expect(rows).toHaveLength(1);
    });

    /**
     * The session row is the record of an unlock, not the credential. Without
     * the cookie the project is shut, which is what makes "lock now" and
     * clearing cookies mean anything (migration 0015).
     */
    it('stays locked when the request presents no token', async () => {
      const rows = await db.as(owner.user, 'select id from evidence');
      expect(rows).toEqual([]);
    });

    it('stays locked when the request presents the wrong token', async () => {
      const rows = await db.as(owner.user, 'select id from evidence', [], {
        unlockTokens: ['not-the-token'],
      });
      expect(rows).toEqual([]);
    });

    /**
     * token_hash is withheld from `authenticated` by the column grants in 0012,
     * and the hash alone would not help anyway: the function hashes what the
     * request presents before comparing.
     */
    it('does not accept the stored hash in place of the token', async () => {
      const [stored] = await db.service<{ token_hash: string }>(
        'select token_hash from project_unlock_sessions where project_id = $1',
        [owner.projectId],
      );

      const rows = await db.as(owner.user, 'select id from evidence', [], {
        unlockTokens: [stored!.token_hash],
      });
      expect(rows).toEqual([]);
    });
  });

  describe('session validity', () => {
    it('ignores an expired session', async () => {
      await clearUnlockSessions();
      const token = await unlockProject(db, owner, -1);

      const rows = await db.as(owner.user, 'select id from evidence', [], {
        unlockTokens: [token],
      });
      expect(rows).toEqual([]);
    });

    it('ignores a revoked session', async () => {
      await clearUnlockSessions();
      const token = await unlockProject(db, owner, 60);
      await db.service(
        `update project_unlock_sessions
            set revoked_at = now(), revoke_reason = 'test'
          where project_id = $1`,
        [owner.projectId],
      );

      const rows = await db.as(owner.user, 'select id from evidence', [], {
        unlockTokens: [token],
      });
      expect(rows).toEqual([]);
    });

    /**
     * Acceptance criterion S3b: idle_lock_minutes is read, not merely stored.
     * The absolute expiry is still hours away here; only inactivity closes it.
     */
    it('ignores a session left idle past idle_lock_minutes', async () => {
      await clearUnlockSessions();
      const token = await unlockProject(db, owner, 480);
      await db.service('update projects set idle_lock_minutes = 15 where id = $1', [
        owner.projectId,
      ]);
      await db.service(
        `update project_unlock_sessions
            set last_active_at = now() - interval '16 minutes'
          where project_id = $1`,
        [owner.projectId],
      );

      const idle = await db.as(owner.user, 'select id from evidence', [], {
        unlockTokens: [token],
      });
      expect(idle).toEqual([]);

      // And the same session works again as soon as it is touched.
      await db.service(
        `update project_unlock_sessions
            set last_active_at = now()
          where project_id = $1`,
        [owner.projectId],
      );

      const active = await db.as(owner.user, 'select id from evidence', [], {
        unlockTokens: [token],
      });
      expect(active).toHaveLength(1);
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
      const token = await unlockProject(db, owner, 60);

      const ownerRows = await db.as(owner.user, 'select id from evidence', [], {
        unlockTokens: [token],
      });
      // Even holding the owner's token, the session belongs to another user.
      const colleagueRows = await db.as(colleague, 'select id from evidence', [], {
        unlockTokens: [token],
      });

      expect(ownerRows).toHaveLength(1);
      expect(colleagueRows).toEqual([]);
    });
  });

  describe('locking a project at all', () => {
    it('refuses to mark a project locked with no password set', async () => {
      const [project] = await db.service<{ id: string }>(
        `insert into projects (workspace_id, name, owner_id, created_by)
         values ($1, 'no password', $2, $2) returning id`,
        [owner.workspaceId, owner.user.id],
      );

      const message = await expectRejected(() =>
        db.service('update projects set is_locked = true where id = $1', [project!.id]),
      );
      expect(message).toMatch(/cannot be locked without a password/i);
    });
  });
});
