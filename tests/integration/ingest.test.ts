/**
 * The ingest pipeline against the real driver.
 *
 * The acceptance criterion for M8 is that one document this build cannot read
 * must not affect anything else, so that is asserted directly: a corrupt file
 * and a good one are queued together and the good one still completes.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const FILES_DIR = await mkdtemp(path.join(tmpdir(), 'ef-ingest-'));

process.env.EF_DATA_DRIVER = 'local';
process.env.EF_LOCAL_DATA_DIR = 'memory://ingest';
process.env.EF_LOCAL_USER_EMAIL = 'ingest@evidenceflow.test';
process.env.EF_LOCAL_SEED = 'false';
process.env.EF_LOCAL_FILES_DIR = FILES_DIR;

const { getLocalDatabase } = await import('@/server/db/local-database');
const { withService, withUser } = await import('@/server/db');
const projectService = await import('@/server/services/projects');
const { uploadEvidenceFile } = await import('@/server/services/evidence-upload');
const { drainQueue } = await import('@/server/processing/ingest-worker');
const { claimJob, requeueStalledJobs } = await import('@/server/db/repositories/jobs');
const processing = await import('@/server/services/processing');

/** A real one-page PDF with known text, built the same way as the e2e fixture. */
function onePagePdf(text: string): Uint8Array {
  const header = '%PDF-1.4\n';
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
      '/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];
  const stream = `BT /F1 24 Tf 72 700 Td (${text}) Tj ET`;
  objects.push(`5 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`);

  let body = '';
  const offsets: number[] = [];
  for (const object of objects) {
    offsets.push(header.length + body.length);
    body += object;
  }

  const xrefStart = header.length + body.length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) xref += `${String(offset).padStart(10, '0')} 00000 n \n`;

  const trailer =
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return new TextEncoder().encode(header + body + xref + trailer);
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
    name: `Ingest ${Date.now()}`,
  });
}, 180_000);

afterAll(async () => {
  const { db } = await getLocalDatabase();
  await db.close();
  await rm(FILES_DIR, { recursive: true, force: true });
});

async function statusOf(evidenceId: string): Promise<string> {
  const [row] = await withService((db) =>
    db.query<{ processing_status: string }>(
      'select processing_status from evidence where id = $1',
      [evidenceId],
    ),
  );
  return row!.processing_status;
}

describe('ingesting a readable document', () => {
  let evidenceId: string;

  beforeAll(async () => {
    const outcome = await uploadEvidenceFile({
      projectId,
      filename: 'loan.pdf',
      bytes: onePagePdf('Loan repayment claim text'),
    });
    if (outcome.status !== 'stored') throw new Error('upload failed');
    evidenceId = outcome.evidenceId;
  });

  it('queues a job when the file is uploaded', async () => {
    const jobs = await processing.listProjectJobs(projectId);
    expect(jobs.some((job) => job.evidenceIds.includes(evidenceId))).toBe(true);
  });

  it('extracts the text, stores pages and chunks, and completes', async () => {
    const result = await drainQueue();
    expect(result.succeeded).toBeGreaterThan(0);

    expect(await statusOf(evidenceId)).toBe('completed');

    const pages = await withService((db) =>
      db.query<{ content: string; pdf_page: number }>(
        `select p.content, p.pdf_page
           from document_pages p
           join documents d on d.id = p.document_id
          where d.evidence_id = $1`,
        [evidenceId],
      ),
    );
    expect(pages).toHaveLength(1);
    expect(pages[0]!.content).toContain('Loan repayment claim text');

    const chunks = await withService((db) =>
      db.query<{ pdf_page: number }>(
        'select pdf_page from document_chunks where evidence_id = $1',
        [evidenceId],
      ),
    );
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every((chunk) => chunk.pdf_page === 1)).toBe(true);
  });

  /** Chunks exist to be found; the search function is what finds them. */
  it('makes the text findable through full-text search', async () => {
    const hits = await withUser(userId, (db) =>
      db.query<{ chunk_id: string; pdf_page: number }>(
        'select chunk_id, pdf_page from app.search_chunks_fulltext($1::uuid[], $2, 10)',
        [[projectId], 'repayment'],
      ),
    );

    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.pdf_page).toBe(1);
  });

  it('replaces rather than duplicates when processed again', async () => {
    const before = await withService((db) =>
      db.query('select id from document_chunks where evidence_id = $1', [evidenceId]),
    );

    await processing.reprocessEvidence(projectId, evidenceId);
    await drainQueue();

    const after = await withService((db) =>
      db.query('select id from document_chunks where evidence_id = $1', [evidenceId]),
    );

    expect(after).toHaveLength(before.length);
  });
});

describe('a document this build cannot read', () => {
  it('fails on its own without taking the rest of the batch with it', async () => {
    // A valid PDF header so it passes upload validation, but a body PDF.js
    // cannot parse — exactly the shape of a real corrupt file.
    const broken = await uploadEvidenceFile({
      projectId,
      filename: 'corrupt.pdf',
      bytes: new TextEncoder().encode('%PDF-1.7\nnot really a pdf at all\n'),
    });
    const good = await uploadEvidenceFile({
      projectId,
      filename: 'fine.pdf',
      bytes: onePagePdf('This one is readable'),
    });

    if (broken.status !== 'stored' || good.status !== 'stored') throw new Error('upload failed');

    const result = await drainQueue();
    expect(result.claimed).toBeGreaterThanOrEqual(2);

    // The acceptance criterion: one bad document, everything else unaffected.
    expect(await statusOf(broken.evidenceId)).toBe('failed');
    expect(await statusOf(good.evidenceId)).toBe('completed');

    const jobs = await processing.listProjectJobs(projectId);
    const failed = jobs.find((job) => job.evidenceIds.includes(broken.evidenceId));
    expect(failed?.status).toBe('failed');
    // The worker's own message, so the reason is visible rather than "failed".
    expect(failed?.error).toBeTruthy();
  });

  it('says a file with no text layer needs OCR rather than calling it empty', async () => {
    // A valid PDF whose single page draws nothing: a scan, in effect.
    const blank = await uploadEvidenceFile({
      projectId,
      filename: 'scan.pdf',
      bytes: onePagePdf(' '),
    });
    if (blank.status !== 'stored') throw new Error('upload failed');

    await drainQueue();

    expect(await statusOf(blank.evidenceId)).toBe('review_required');

    const [row] = await withService((db) =>
      db.query<{ processing_error: string | null }>(
        'select processing_error from evidence where id = $1',
        [blank.evidenceId],
      ),
    );
    expect(row!.processing_error).toMatch(/OCR/i);
  });
});

describe('the queue itself', () => {
  it('claims a job only once', async () => {
    await processing.reprocessEvidence(
      projectId,
      (await withService((db) =>
        db.query<{ id: string }>('select id from evidence where project_id = $1 limit 1', [
          projectId,
        ]),
      ))[0]!.id,
    );

    const first = await claimJob('worker-a');
    const second = await claimJob('worker-b');

    expect(first).not.toBeNull();
    // `for update skip locked`: the second worker skips the claimed row. With
    // nothing else queued it gets nothing, rather than the same job twice.
    expect(second?.id).not.toBe(first?.id);
  });

  it('revives a job abandoned by a worker that stopped', async () => {
    await withService((db) =>
      db.query(
        `update analysis_jobs
            set status = 'running', locked_by = 'ghost',
                locked_at = now() - interval '30 minutes', attempts = 1
          where project_id = $1`,
        [projectId],
      ),
    );

    const revived = await requeueStalledJobs(15);
    expect(revived).toBeGreaterThan(0);

    const jobs = await processing.listProjectJobs(projectId);
    expect(jobs.some((job) => job.status === 'queued')).toBe(true);
  });

  it('cancels a queued job, and will not cancel a finished one', async () => {
    const jobs = await processing.listProjectJobs(projectId);
    const queued = jobs.find((job) => job.status === 'queued');
    if (queued) {
      await processing.cancelJob(projectId, queued.id);
      const after = await processing.listProjectJobs(projectId);
      expect(after.find((job) => job.id === queued.id)?.status).toBe('cancelled');
    }

    const finished = (await processing.listProjectJobs(projectId)).find(
      (job) => job.status === 'succeeded',
    );
    if (finished) {
      await expect(processing.cancelJob(projectId, finished.id)).rejects.toMatchObject({
        code: 'CONFLICT',
      });
    }
  });
});
