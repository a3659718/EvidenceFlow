import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTestDatabase, type TestDatabase, type TestUser } from '../db/harness';

const SEED = path.resolve(import.meta.dirname, '..', '..', 'supabase', 'seed.sql');

/**
 * The sample data ships in the repository, so it has to stay invented and it
 * has to keep working. These tests also pin the two rules the seed exists to
 * demonstrate: a shared exhibit is linked, not duplicated, and a date known
 * only to the year keeps that precision.
 */
describe('seed data', () => {
  let db: TestDatabase;
  let user: TestUser;
  let seedSql: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    seedSql = await readFile(SEED, 'utf8');
    user = await db.createUser('seed-user@example.test');
    await db.service(seedSql);
  });

  afterAll(async () => {
    await db?.close();
  });

  it('creates the sample project for the existing account', async () => {
    const rows = await db.service<{ name: string; owner_id: string }>(
      'select name, owner_id from projects',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.owner_id).toBe(user.id);
  });

  it('is idempotent', async () => {
    await db.service(seedSql);
    const rows = await db.service('select id from projects');
    expect(rows).toHaveLength(1);
  });

  it('links one exhibit to two cases without copying it', async () => {
    const [row] = await db.service<{ links: string; evidence_rows: string }>(
      `select (select count(*) from evidence_case_links ecl
                 join evidence e on e.id = ecl.evidence_id
                where e.evidence_number = 'E-003')::text as links,
              (select count(*) from evidence where evidence_number = 'E-003')::text as evidence_rows`,
    );
    expect(row?.links).toBe('2');
    expect(row?.evidence_rows).toBe('1');
  });

  it('keeps year-only dates at year precision', async () => {
    const [event] = await db.service<{ start_date: string; start_precision: string }>(
      `select start_date, start_precision from events where title = '甲貿易設立'`,
    );
    expect(event?.start_precision).toBe('year');

    const [evidence] = await db.service<{ document_date_precision: string }>(
      `select document_date_precision from evidence where evidence_number = 'E-003'`,
    );
    expect(evidence?.document_date_precision).toBe('year');
  });

  it('attaches a confidence score only to the model-suggested relationship', async () => {
    const rows = await db.service<{ source: string; confidence: number | null }>(
      'select source, confidence from relationships order by source',
    );
    expect(rows).toEqual([
      { source: 'ai_suggested', confidence: expect.any(Number) },
      { source: 'manual', confidence: null },
    ]);
  });

  it('leaves every claim pending human review', async () => {
    const rows = await db.service<{ status: string }>('select status from claims');
    expect(rows.every((r) => r.status === 'pending_review')).toBe(true);
  });

  it('attaches no files, because nothing has been uploaded', async () => {
    const rows = await db.service<{ storage_path: string | null; processing_status: string }>(
      'select storage_path, processing_status from evidence',
    );
    expect(rows.every((r) => r.storage_path === null)).toBe(true);
    expect(rows.every((r) => r.processing_status === 'pending')).toBe(true);
  });

  it('does nothing when there is no account', async () => {
    const empty = await createTestDatabase();
    await empty.service(seedSql);
    const rows = await empty.service('select id from projects');
    await empty.close();
    expect(rows).toEqual([]);
  });
});
