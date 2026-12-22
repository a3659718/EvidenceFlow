/**
 * Uploading evidence, against the real driver and the real policies.
 *
 * Files go to a directory of this test's own, which is removed afterwards, so
 * nothing here can touch a developer's working data.
 */
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const FILES_DIR = await mkdtemp(path.join(tmpdir(), 'ef-upload-'));

process.env.EF_DATA_DRIVER = 'local';
process.env.EF_LOCAL_DATA_DIR = 'memory://evidence-upload';
process.env.EF_LOCAL_USER_EMAIL = 'upload@evidenceflow.test';
process.env.EF_LOCAL_SEED = 'false';
process.env.EF_LOCAL_FILES_DIR = FILES_DIR;
process.env.EF_MAX_UPLOAD_MB = '1';

const { getLocalDatabase } = await import('@/server/db/local-database');
const { withService } = await import('@/server/db');
const projectService = await import('@/server/services/projects');
const lockService = await import('@/server/services/project-lock');
const { uploadEvidenceFile, readEvidenceFile } = await import(
  '@/server/services/evidence-upload'
);
const { listEvidence } = await import('@/server/db/repositories/evidence');
const { readObject } = await import('@/server/storage');
const { __resetCookies } = await import('../stubs/next-headers');

function pdf(body: string): Uint8Array {
  return new TextEncoder().encode(`%PDF-1.7\n${body}\n%%EOF\n`);
}

let userId: string;
let workspaceId: string;
let projectId: string;

beforeAll(async () => {
  const bootstrap = await getLocalDatabase();
  userId = bootstrap.userId;

  const { workspaces } = await projectService.getProjectListView();
  workspaceId = workspaces[0]!.id;
  projectId = await projectService.createProjectForUser({
    workspaceId,
    name: `Upload ${Date.now()}`,
  });
}, 180_000);

afterAll(async () => {
  const { db } = await getLocalDatabase();
  await db.close();
  await rm(FILES_DIR, { recursive: true, force: true });
});

describe('uploading a file', () => {
  it('stores it, numbers it, and records its hash', async () => {
    const outcome = await uploadEvidenceFile({
      projectId,
      filename: 'contract.pdf',
      bytes: pdf('loan agreement'),
    });

    expect(outcome.status).toBe('stored');
    if (outcome.status !== 'stored') return;
    expect(outcome.evidenceNumber).toMatch(/^E-\d{3}$/);

    const [row] = await withService((db) =>
      db.query<{ sha256: string; storage_path: string; file_type: string; file_size: string }>(
        'select sha256, storage_path, file_type, file_size from evidence where id = $1',
        [outcome.evidenceId],
      ),
    );

    expect(row!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(row!.file_type).toBe('application/pdf');

    // The bytes really are on disk, and really are the bytes we sent.
    const stored = await readObject(row!.storage_path);
    expect(new TextDecoder().decode(stored)).toContain('loan agreement');
  });

  /**
   * The storage key is a private path. It is not selected by any query that
   * reaches the browser, and the filename never becomes part of it.
   */
  it('keeps the storage key out of the listing, and out of the path', async () => {
    const evidence = await listEvidence(userId, projectId);
    expect(JSON.stringify(evidence)).not.toContain('storage');
    for (const item of evidence) {
      expect(Object.keys(item)).not.toContain('storagePath');
    }

    const [row] = await withService((db) =>
      db.query<{ storage_path: string }>(
        'select storage_path from evidence where project_id = $1 limit 1',
        [projectId],
      ),
    );
    // workspace/project/uuid — nothing the uploader chose.
    expect(row!.storage_path).toMatch(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/);
    expect(row!.storage_path).not.toContain('contract');
  });

  it('creates the document and its first version alongside the evidence', async () => {
    const rows = await withService((db) =>
      db.query<{ version: number; note: string; sha256: string }>(
        `select v.version, v.note, v.sha256
           from document_versions v
           join documents d on d.id = v.document_id
          where d.project_id = $1`,
        [projectId],
      ),
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]!.version).toBe(1);
    expect(rows[0]!.note).toBe('original upload');
  });

  it('does not store the same bytes twice', async () => {
    const before = (await listEvidence(userId, projectId)).length;

    const outcome = await uploadEvidenceFile({
      projectId,
      filename: 'contract-copy.pdf',
      bytes: pdf('loan agreement'),
    });

    expect(outcome.status).toBe('duplicate');
    if (outcome.status !== 'duplicate') return;
    expect(outcome.evidenceNumber).toMatch(/^E-\d{3}$/);

    expect(await listEvidence(userId, projectId)).toHaveLength(before);
  });

  it('gives concurrent uploads distinct numbers', async () => {
    const outcomes = await Promise.all([
      uploadEvidenceFile({ projectId, filename: 'a.pdf', bytes: pdf('one') }),
      uploadEvidenceFile({ projectId, filename: 'b.pdf', bytes: pdf('two') }),
      uploadEvidenceFile({ projectId, filename: 'c.pdf', bytes: pdf('three') }),
    ]);

    const numbers = outcomes.map((outcome) =>
      outcome.status === 'stored' ? outcome.evidenceNumber : null,
    );

    expect(new Set(numbers).size).toBe(3);
  });
});

describe('what is refused', () => {
  it('refuses a file whose contents do not match its extension', async () => {
    await expect(
      uploadEvidenceFile({
        projectId,
        filename: 'invoice.pdf',
        bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0]),
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', message: 'unsupportedType' });
  });

  it('refuses a type that is not on the whitelist', async () => {
    await expect(
      uploadEvidenceFile({
        projectId,
        filename: 'payload.exe',
        bytes: new Uint8Array([0x4d, 0x5a, 0x90, 0]),
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('refuses an empty file', async () => {
    await expect(
      uploadEvidenceFile({ projectId, filename: 'empty.pdf', bytes: new Uint8Array() }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', message: 'emptyFile' });
  });

  it('refuses a file over the size limit, and stores nothing', async () => {
    const before = (await listEvidence(userId, projectId)).length;
    const huge = new Uint8Array(2 * 1024 * 1024);
    huge.set(pdf('x'));

    await expect(
      uploadEvidenceFile({ projectId, filename: 'huge.pdf', bytes: huge }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', message: 'fileTooLarge' });

    expect(await listEvidence(userId, projectId)).toHaveLength(before);
  });

  /** Writing into a project you are not allowed to read is still writing. */
  it('refuses to upload into a locked project', async () => {
    __resetCookies();
    const locked = await projectService.createProjectForUser({
      workspaceId,
      name: `Locked upload ${Date.now()}`,
    });
    const password = 'a sufficiently long passphrase';
    await lockService.setProjectPassword(locked, { password, confirm: password });
    await lockService.lockProjectNow(locked);

    await expect(
      uploadEvidenceFile({ projectId: locked, filename: 'x.pdf', bytes: pdf('x') }),
    ).rejects.toMatchObject({ code: 'PROJECT_LOCKED' });
  });

  /**
   * A storage key comes from a database row, and a row is only as trustworthy
   * as everything that has ever written to it.
   */
  it('refuses a storage key that escapes the files directory', async () => {
    for (const key of ['../../../etc/passwd', 'a/b/../../../x', 'not-a-key']) {
      await expect(readObject(key)).rejects.toThrow(/storage key/i);
    }
  });
});

describe('downloading', () => {
  it('returns the bytes and writes an audit entry', async () => {
    const evidence = await listEvidence(userId, projectId);
    const withFile = evidence.find((item) => item.hasFile)!;

    const file = await readEvidenceFile(withFile.id);

    expect(file.mimeType).toBe('application/pdf');
    expect(file.filename).toMatch(/\.pdf$/);
    expect(new TextDecoder().decode(file.bytes)).toContain('%PDF-');

    const audit = await withService((db) =>
      db.query(
        `select 1 from audit_logs
          where target_id = $1 and action = 'evidence.downloaded'`,
        [withFile.id],
      ),
    );
    expect(audit.length).toBeGreaterThan(0);
  });

  it('reports a missing record as not found rather than erroring', async () => {
    await expect(
      readEvidenceFile('00000000-0000-0000-0000-000000000000'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('the files directory', () => {
  it('holds exactly one object per stored record', async () => {
    const stored = await withService((db) =>
      db.query<{ storage_path: string }>(
        'select storage_path from evidence where project_id = $1 and storage_path is not null',
        [projectId],
      ),
    );

    for (const row of stored) {
      const info = await stat(path.join(FILES_DIR, row.storage_path));
      expect(info.isFile()).toBe(true);
    }
  });
});
