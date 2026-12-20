import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { seedTenant, type Tenant } from '../db/fixtures';
import { createTestDatabase, expectRejected, type TestDatabase } from '../db/harness';

/**
 * Acceptance criteria S1, S2, S4 (docs/ACCEPTANCE_CRITERIA.md §2).
 *
 * These queries bypass the application entirely and hit the database as the
 * `authenticated` role, which is what an attacker with a stolen anon key and a
 * valid session would be able to do. Everything they can reach must be their
 * own.
 */
describe('tenant isolation', () => {
  let db: TestDatabase;
  let alice: Tenant;
  let bob: Tenant;

  beforeAll(async () => {
    db = await createTestDatabase();
    alice = await seedTenant(db, 'alice@example.test', 'alice');
    bob = await seedTenant(db, 'bob@example.test', 'bob');
  });

  afterAll(async () => {
    await db?.close();
  });

  it('seeds each account with its own workspace', async () => {
    expect(alice.workspaceId).not.toBe(bob.workspaceId);
    expect(alice.user.id).not.toBe(bob.user.id);
  });

  describe('workspaces', () => {
    it('shows a user only their own workspace', async () => {
      const rows = await db.as<{ id: string }>(alice.user, 'select id from workspaces');
      expect(rows.map((r) => r.id)).toEqual([alice.workspaceId]);
    });

    it('returns nothing when asking for another workspace by id', async () => {
      const rows = await db.as(alice.user, 'select id from workspaces where id = $1', [
        bob.workspaceId,
      ]);
      expect(rows).toEqual([]);
    });

    it('hides another workspace\u2019s membership rows', async () => {
      const rows = await db.as(alice.user, 'select user_id from workspace_members');
      expect(rows).toHaveLength(1);
    });
  });

  describe('projects and cases', () => {
    it('lists only the projects the user belongs to', async () => {
      const rows = await db.as<{ id: string }>(alice.user, 'select id from projects');
      expect(rows.map((r) => r.id)).toEqual([alice.projectId]);
    });

    it('returns nothing for a tampered project id', async () => {
      const rows = await db.as(alice.user, 'select id, name from projects where id = $1', [
        bob.projectId,
      ]);
      expect(rows).toEqual([]);
    });

    it('hides cases from another project', async () => {
      const rows = await db.as(alice.user, 'select id from cases where project_id = $1', [
        bob.projectId,
      ]);
      expect(rows).toEqual([]);
    });
  });

  describe('evidence and extracted content', () => {
    it('hides another tenant\u2019s evidence rows', async () => {
      const rows = await db.as(alice.user, 'select id, title from evidence');
      expect(rows).toHaveLength(1);
    });

    it('never discloses a storage path belonging to another tenant', async () => {
      const rows = await db.as(
        alice.user,
        'select storage_path from evidence where id = $1',
        [bob.evidenceId],
      );
      expect(rows).toEqual([]);
    });

    it('hides page text, chunks and embeddings', async () => {
      for (const table of ['document_pages', 'document_chunks', 'document_embeddings']) {
        const rows = await db.as(
          alice.user,
          `select 1 from ${table} where project_id = $1`,
          [bob.projectId],
        );
        expect(rows, `${table} leaked`).toEqual([]);
      }
    });

    it('hides entities and chat sessions', async () => {
      const entities = await db.as(alice.user, 'select id from entities');
      const sessions = await db.as(alice.user, 'select id from ai_chat_sessions');
      expect(entities).toHaveLength(1);
      expect(sessions).toHaveLength(1);
    });
  });

  describe('writes', () => {
    it('refuses to insert a row into another tenant\u2019s project', async () => {
      const message = await expectRejected(() =>
        db.as(
          alice.user,
          `insert into cases (workspace_id, project_id, name)
           values ($1, $2, 'injected case')`,
          [bob.workspaceId, bob.projectId],
        ),
      );
      expect(message).toMatch(/row-level security|policy/i);
    });

    it('refuses to update another tenant\u2019s evidence', async () => {
      const rows = await db.as(
        alice.user,
        `update evidence set title = 'tampered' where id = $1 returning id`,
        [bob.evidenceId],
      );
      expect(rows).toEqual([]);

      const [check] = await db.service<{ title: string }>(
        'select title from evidence where id = $1',
        [bob.evidenceId],
      );
      expect(check?.title).toBe('bob contract');
    });

    it('refuses to delete another tenant\u2019s rows', async () => {
      const rows = await db.as(
        alice.user,
        'delete from entities where id = $1 returning id',
        [bob.entityId],
      );
      expect(rows).toEqual([]);

      const remaining = await db.service('select id from entities where id = $1', [
        bob.entityId,
      ]);
      expect(remaining).toHaveLength(1);
    });

    it('refuses to add itself to another tenant\u2019s project', async () => {
      const message = await expectRejected(() =>
        db.as(
          alice.user,
          `insert into project_members (project_id, workspace_id, user_id, role)
           values ($1, $2, $3, 'owner')`,
          [bob.projectId, bob.workspaceId, alice.user.id],
        ),
      );
      expect(message).toMatch(/row-level security|policy/i);
    });

    it('refuses to grant itself workspace membership', async () => {
      const message = await expectRejected(() =>
        db.as(
          alice.user,
          `insert into workspace_members (workspace_id, user_id, role)
           values ($1, $2, 'admin')`,
          [bob.workspaceId, alice.user.id],
        ),
      );
      expect(message).toMatch(/row-level security|policy/i);
    });
  });

  describe('secrets', () => {
    it('refuses to read project password hashes', async () => {
      const message = await expectRejected(() =>
        db.as(alice.user, 'select password_hash from project_passwords'),
      );
      expect(message).toMatch(/permission denied/i);
    });

    it('shows a user only their own unlock sessions', async () => {
      await db.service(
        `insert into project_unlock_sessions (project_id, user_id, token_hash, expires_at)
         values ($1, $2, 'secret-hash', now() + interval '1 hour')`,
        [bob.projectId, bob.user.id],
      );

      const rows = await db.as(alice.user, 'select id from project_unlock_sessions');
      expect(rows).toEqual([]);
    });

    it('does not expose the unlock token hash column to clients', async () => {
      const message = await expectRejected(() =>
        db.as(bob.user, 'select token_hash from project_unlock_sessions'),
      );
      expect(message).toMatch(/permission denied/i);
    });
  });

  describe('unauthenticated access', () => {
    it('rejects every table for the anon role', async () => {
      for (const table of ['projects', 'evidence', 'document_chunks', 'workspaces']) {
        const message = await expectRejected(() => db.anon(`select 1 from ${table}`));
        expect(message, `${table} readable by anon`).toMatch(/permission denied/i);
      }
    });
  });

  describe('profiles', () => {
    it('does not expose the email address of an unrelated user', async () => {
      const rows = await db.as(alice.user, 'select email from profiles');
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ email: 'alice@example.test' });
    });
  });
});
