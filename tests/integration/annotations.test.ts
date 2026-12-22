/**
 * Highlights and citations against the real driver.
 *
 * The DoD for M7 is that annotating never changes the original file, so that
 * is asserted directly: the stored bytes and their hash are compared before
 * and after.
 */
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const FILES_DIR = await mkdtemp(path.join(tmpdir(), 'ef-annot-'));

process.env.EF_DATA_DRIVER = 'local';
process.env.EF_LOCAL_DATA_DIR = 'memory://annotations';
process.env.EF_LOCAL_USER_EMAIL = 'annot@evidenceflow.test';
process.env.EF_LOCAL_SEED = 'false';
process.env.EF_LOCAL_FILES_DIR = FILES_DIR;

const { getLocalDatabase } = await import('@/server/db/local-database');
const { withService } = await import('@/server/db');
const projectService = await import('@/server/services/projects');
const lockService = await import('@/server/services/project-lock');
const { uploadEvidenceFile } = await import('@/server/services/evidence-upload');
const annotations = await import('@/server/services/annotations');
const { getEvidenceDocumentView } = await import('@/server/services/evidence');
const { readObject } = await import('@/server/storage');
const { __resetCookies } = await import('../stubs/next-headers');

const RECTS = [{ x: 72, y: 700, width: 180, height: 12 }];
const QUOTE = '借款金額為新台幣五百萬元整';

let workspaceId: string;
let projectId: string;
let evidenceId: string;
let storagePath: string;

beforeAll(async () => {
  await getLocalDatabase();

  const { workspaces } = await projectService.getProjectListView();
  workspaceId = workspaces[0]!.id;
  projectId = await projectService.createProjectForUser({
    workspaceId,
    name: `Annotate ${Date.now()}`,
  });

  const outcome = await uploadEvidenceFile({
    projectId,
    filename: 'contract.pdf',
    bytes: new TextEncoder().encode(`%PDF-1.7\n${QUOTE}\n%%EOF\n`),
  });

  if (outcome.status !== 'stored') throw new Error('upload did not store');
  evidenceId = outcome.evidenceId;

  const [row] = await withService((db) =>
    db.query<{ storage_path: string }>(
      'select storage_path from evidence where id = $1',
      [evidenceId],
    ),
  );
  storagePath = row!.storage_path;
}, 180_000);

afterAll(async () => {
  const { db } = await getLocalDatabase();
  await db.close();
  await rm(FILES_DIR, { recursive: true, force: true });
});

describe('highlights', () => {
  let annotationId: string;

  it('records where it sits and what was selected', async () => {
    const created = await annotations.createAnnotation({
      projectId,
      evidenceId,
      pdfPage: 3,
      color: 'amber',
      rects: RECTS,
      selectedText: QUOTE,
    });

    annotationId = created.id;
    expect(created.pdfPage).toBe(3);
    expect(created.rects).toEqual(RECTS);
    expect(created.selectedText).toBe(QUOTE);
    expect(created.hasCitation).toBe(false);
  });

  /**
   * The acceptance criterion for M7: the original is read only. A highlight is
   * a row beside the document, never an edit to it.
   */
  it('does not touch the stored file', async () => {
    const before = await readObject(storagePath);
    const beforeHash = createHash('sha256').update(before).digest('hex');

    await annotations.createAnnotation({
      projectId,
      evidenceId,
      pdfPage: 1,
      color: 'green',
      rects: RECTS,
      selectedText: 'another passage',
    });

    const after = await readObject(storagePath);
    expect(createHash('sha256').update(after).digest('hex')).toBe(beforeHash);

    // And the hash recorded at upload still matches the bytes on disk.
    const [row] = await withService((db) =>
      db.query<{ sha256: string }>('select sha256 from evidence where id = $1', [evidenceId]),
    );
    expect(row!.sha256).toBe(beforeHash);
  });

  it('rejects coordinates that are not rectangles', async () => {
    await expect(
      annotations.createAnnotation({
        projectId,
        evidenceId,
        pdfPage: 1,
        rects: [{ x: 0, y: 0, width: 0, height: 10 }],
        selectedText: 'x',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    await expect(
      annotations.createAnnotation({
        projectId,
        evidenceId,
        pdfPage: 0,
        rects: RECTS,
        selectedText: 'x',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('lists them with the document', async () => {
    const view = await getEvidenceDocumentView(projectId, evidenceId);

    expect(view.annotations.length).toBeGreaterThanOrEqual(2);
    expect(view.canWrite).toBe(true);
    // The storage key has no business in a page's data.
    expect(JSON.stringify(view)).not.toContain(storagePath);
  });

  it('removes one without disturbing the rest', async () => {
    const before = (await annotations.listAnnotationsFor(projectId, evidenceId)).length;
    const extra = await annotations.createAnnotation({
      projectId,
      evidenceId,
      pdfPage: 2,
      rects: RECTS,
      selectedText: 'temporary',
    });

    await annotations.removeAnnotation(projectId, extra.id);

    const after = await annotations.listAnnotationsFor(projectId, evidenceId);
    expect(after).toHaveLength(before);
    expect(after.some((item) => item.id === extra.id)).toBe(false);
  });

  describe('citations', () => {
    it('quotes the stored highlight, not whatever the caller sends', async () => {
      const citation = await annotations.createCitation({
        projectId,
        annotationId,
        printedPage: 'A-3',
        // A caller could try to supply its own quote; the schema has no such
        // field and the service reads the text from the row instead.
        quote: 'something the document never said',
      });

      expect(citation.quote).toBe(QUOTE);
      expect(citation.pdfPage).toBe(3);
      expect(citation.printedPage).toBe('A-3');
      expect(citation.label).toContain('PDF p.3');
      expect(citation.label).toContain('A-3');
    });

    it('marks the highlight as cited', async () => {
      const list = await annotations.listAnnotationsFor(projectId, evidenceId);
      expect(list.find((item) => item.id === annotationId)?.hasCitation).toBe(true);
    });

    it('refuses a highlight that does not exist', async () => {
      await expect(
        annotations.createCitation({
          projectId,
          annotationId: '00000000-0000-0000-0000-000000000000',
        }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
  });
});

describe('a locked project', () => {
  it('hides its highlights and refuses new ones', async () => {
    __resetCookies();
    const password = 'a sufficiently long passphrase';
    await lockService.setProjectPassword(projectId, { password, confirm: password });
    await lockService.lockProjectNow(projectId);

    await expect(annotations.listAnnotationsFor(projectId, evidenceId)).rejects.toMatchObject({
      code: 'PROJECT_LOCKED',
    });

    await expect(
      annotations.createAnnotation({
        projectId,
        evidenceId,
        pdfPage: 1,
        rects: RECTS,
        selectedText: 'while locked',
      }),
    ).rejects.toMatchObject({ code: 'PROJECT_LOCKED' });

    await lockService.unlockProject(projectId, { password });
    expect((await annotations.listAnnotationsFor(projectId, evidenceId)).length).toBeGreaterThan(0);
  });
});
