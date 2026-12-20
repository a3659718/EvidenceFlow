import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTestDatabase, type TestDatabase } from '../db/harness';

/**
 * Structural guarantees that must hold for every table, now and after every
 * future migration. A new table that forgets RLS is the single most likely way
 * to leak one tenant's evidence to another, so it fails the build here rather
 * than in production (docs/SECURITY.md T1).
 */
describe('migrations', () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  afterAll(async () => {
    await db?.close();
  });

  it('creates every table the schema document specifies', async () => {
    const rows = await db.service<{ table_name: string }>(
      `select table_name from information_schema.tables
        where table_schema = 'public' and table_type = 'BASE TABLE'
        order by table_name`,
    );
    const tables = rows.map((r) => r.table_name);

    for (const expected of [
      'profiles',
      'workspaces',
      'workspace_members',
      'projects',
      'project_members',
      'project_passwords',
      'project_unlock_sessions',
      'cases',
      'documents',
      'document_versions',
      'document_pages',
      'document_chunks',
      'document_embeddings',
      'evidence',
      'evidence_case_links',
      'annotations',
      'citations',
      'entities',
      'entity_aliases',
      'entity_evidence_links',
      'relationships',
      'relationship_evidence_links',
      'events',
      'event_evidence_links',
      'claims',
      'claim_evidence_links',
      'analysis_jobs',
      'analysis_results',
      'analysis_findings',
      'ai_chat_sessions',
      'ai_chat_messages',
      'investigation_tasks',
      'reports',
      'report_versions',
      'saved_searches',
      'user_preferences',
      'workspace_tabs',
      'audit_logs',
      'usage_records',
    ]) {
      expect(tables, `missing table ${expected}`).toContain(expected);
    }
  });

  it('enables and forces row level security on every table', async () => {
    const unprotected = await db.service<{ tablename: string }>(
      `select tablename from pg_tables
        where schemaname = 'public'
          and not exists (
            select 1 from pg_class c
              join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public'
               and c.relname = pg_tables.tablename
               and c.relrowsecurity
               and c.relforcerowsecurity
          )
        order by tablename`,
    );

    expect(unprotected.map((r) => r.tablename)).toEqual([]);
  });

  it('gives the anon role no access to any table', async () => {
    const granted = await db.service<{ table_name: string }>(
      `select distinct table_name from information_schema.role_table_grants
        where grantee = 'anon' and table_schema = 'public'`,
    );

    expect(granted).toEqual([]);
  });

  it('keeps password hashes out of reach of the authenticated role', async () => {
    const granted = await db.service<{ privilege_type: string }>(
      `select privilege_type from information_schema.role_table_grants
        where grantee = 'authenticated'
          and table_schema = 'public'
          and table_name = 'project_passwords'`,
    );

    expect(granted).toEqual([]);
  });

  it('defines no policy on the password table at all', async () => {
    const policies = await db.service<{ policyname: string }>(
      `select policyname from pg_policies
        where schemaname = 'public' and tablename = 'project_passwords'`,
    );

    expect(policies).toEqual([]);
  });

  it('records the content_text domain for untrusted document text', async () => {
    const [domain] = await db.service<{ domain_name: string }>(
      `select domain_name from information_schema.domains
        where domain_schema = 'public' and domain_name = 'content_text'`,
    );

    expect(domain?.domain_name).toBe('content_text');
  });
});
