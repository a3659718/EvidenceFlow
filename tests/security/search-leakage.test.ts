import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { seedTenant, type Tenant } from '../db/fixtures';
import { createTestDatabase, type TestDatabase } from '../db/harness';

/**
 * Acceptance criterion S6 (docs/ACCEPTANCE_CRITERIA.md §2).
 *
 * Retrieval is where isolation is easiest to lose: a search that filters after
 * fetching, or a vector index queried outside the policy, would hand another
 * tenant's evidence straight to the model. The project_ids argument can only
 * narrow the result — never widen it (docs/SECURITY.md T7).
 */
describe('search isolation', () => {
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

  const BOB_EMBEDDING = 'array_fill(0.02::real, array[1536])::extensions.vector';

  describe('full text', () => {
    it('finds the caller\u2019s own chunks', async () => {
      const rows = await db.as<{ chunk_id: string }>(
        alice.user,
        'select chunk_id from app.search_chunks_fulltext($1::uuid[], $2, 10)',
        [[alice.projectId], 'confidential'],
      );
      expect(rows.map((r) => r.chunk_id)).toEqual([alice.chunkId]);
    });

    it('returns nothing when asked for another tenant\u2019s project', async () => {
      const rows = await db.as(
        alice.user,
        'select chunk_id from app.search_chunks_fulltext($1::uuid[], $2, 10)',
        [[bob.projectId], 'confidential'],
      );
      expect(rows).toEqual([]);
    });

    it('drops the foreign project when both ids are passed', async () => {
      const rows = await db.as<{ chunk_id: string }>(
        alice.user,
        'select chunk_id from app.search_chunks_fulltext($1::uuid[], $2, 10)',
        [[alice.projectId, bob.projectId], 'confidential'],
      );
      expect(rows.map((r) => r.chunk_id)).toEqual([alice.chunkId]);
    });
  });

  describe('semantic', () => {
    it('finds the caller\u2019s own chunks', async () => {
      const rows = await db.as<{ chunk_id: string }>(
        alice.user,
        `select chunk_id from app.search_chunks_semantic($1::uuid[], ${BOB_EMBEDDING}, 10)`,
        [[alice.projectId]],
      );
      expect(rows.map((r) => r.chunk_id)).toEqual([alice.chunkId]);
    });

    it('returns nothing for a foreign project even with a matching vector', async () => {
      // The query vector is exactly bob's embedding: the nearest neighbour in
      // the table is his chunk, and it must still not come back.
      const rows = await db.as(
        alice.user,
        `select chunk_id from app.search_chunks_semantic($1::uuid[], ${BOB_EMBEDDING}, 10)`,
        [[bob.projectId]],
      );
      expect(rows).toEqual([]);
    });

    it('never returns a foreign chunk when every project id is passed', async () => {
      const allProjects = await db.service<{ id: string }>('select id from projects');
      const rows = await db.as<{ chunk_id: string }>(
        alice.user,
        `select chunk_id from app.search_chunks_semantic($1::uuid[], ${BOB_EMBEDDING}, 50)`,
        [allProjects.map((r) => r.id)],
      );
      expect(rows.map((r) => r.chunk_id)).toEqual([alice.chunkId]);
    });
  });

  it('does not leak content through the returned text column', async () => {
    const rows = await db.as<{ content: string }>(
      alice.user,
      'select content from app.search_chunks_fulltext($1::uuid[], $2, 50)',
      [[alice.projectId, bob.projectId], 'confidential'],
    );

    for (const row of rows) {
      expect(row.content).not.toContain('bob');
    }
  });
});
