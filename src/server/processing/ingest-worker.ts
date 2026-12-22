import 'server-only';

import { randomUUID } from 'node:crypto';

import { recordAudit } from '@/server/audit';
import {
  readIngestTarget,
  replaceDocumentText,
  setProcessingStatus,
} from '@/server/db/repositories/document-text';
import { claimJob, finishJob, setJobProgress } from '@/server/db/repositories/jobs';
import { extractPdfText } from '@/server/processing/extract-pdf';
import { readObject } from '@/server/storage';
import { chunkPages } from '@/shared/processing/chunking';

/**
 * The ingest worker.
 *
 * Claims one job at a time and does the whole of it, or fails that one job.
 * **A document this build cannot read must not affect anything else** — that
 * is the acceptance criterion for M8, and it is why every failure is caught
 * per job and written to that job's row rather than thrown.
 *
 * There is no separate worker process yet. `drainQueue` is called from a route
 * handler after an upload and from a button, which is honest about what it is:
 * work that happens while someone is waiting. A hosted deployment replaces the
 * caller with a scheduled function; the queue, the claim and the state machine
 * do not change (docs/KNOWN_ISSUES.md K27).
 */
export interface DrainResult {
  claimed: number;
  succeeded: number;
  failed: number;
}

/** Bounded so one request cannot run for ever on a long queue. */
const MAX_JOBS_PER_DRAIN = 10;

export async function drainQueue(limit = MAX_JOBS_PER_DRAIN): Promise<DrainResult> {
  const worker = `local-${process.pid}-${randomUUID().slice(0, 8)}`;
  const result: DrainResult = { claimed: 0, succeeded: 0, failed: 0 };

  // Strictly one job at a time: the local driver is a single database
  // connection, and claiming in parallel would only queue behind itself.
  for (let index = 0; index < limit; index += 1) {
    const job = await claimJob(worker);
    if (!job) break;

    result.claimed += 1;

    try {
      await runIngestJob(job.id, job.workspaceId, job.evidenceIds);
      await finishJob(job.id, { status: 'succeeded' });
      result.succeeded += 1;
    } catch (error) {
      // One unreadable document fails its own job and nothing else.
      const message = error instanceof Error ? error.message : 'unknown error';
      await finishJob(job.id, { status: 'failed', error: message.slice(0, 500) });
      result.failed += 1;

      for (const evidenceId of job.evidenceIds) {
        await setProcessingStatus(evidenceId, 'failed', message.slice(0, 500));
      }
    }
  }

  return result;
}

async function runIngestJob(
  jobId: string,
  workspaceId: string,
  evidenceIds: string[],
): Promise<void> {
  let done = 0;

  for (const evidenceId of evidenceIds) {
    await ingestOne(evidenceId);
    done += 1;
    await setJobProgress(jobId, (done / Math.max(1, evidenceIds.length)) * 100);
  }

  void workspaceId;
}

async function ingestOne(evidenceId: string): Promise<void> {
  const target = await readIngestTarget(evidenceId);

  if (!target) {
    throw new Error('The evidence record has no stored file to read.');
  }

  await setProcessingStatus(evidenceId, 'processing');

  if (target.mimeType !== 'application/pdf') {
    // Plain text needs no extraction; images need OCR, which is M12. Either
    // way, saying so beats leaving the record in `processing` for ever.
    await setProcessingStatus(
      evidenceId,
      'review_required',
      `No text extractor for ${target.mimeType ?? 'unknown'} yet.`,
    );
    return;
  }

  const bytes = await readObject(target.storagePath);
  const extracted = await extractPdfText(new Uint8Array(bytes));
  const chunks = chunkPages(
    extracted.pages.map((page) => ({
      pdfPage: page.pdfPage,
      printedPage: page.printedPage,
      text: page.text,
    })),
  );

  await replaceDocumentText({
    workspaceId: target.workspaceId,
    projectId: target.projectId,
    evidenceId,
    documentId: target.documentId,
    pageCount: extracted.pageCount,
    pages: extracted.pages,
    chunks,
  });

  // A PDF whose pages are all images carries no text. That is not a failure
  // and it is not success either: it needs OCR, and the record says so
  // instead of looking like a document with nothing in it.
  const everyPageEmpty = extracted.emptyPages.length === extracted.pageCount;

  await setProcessingStatus(
    evidenceId,
    everyPageEmpty ? 'review_required' : 'completed',
    everyPageEmpty
      ? 'No text layer found. This looks like a scan and needs OCR (M12).'
      : undefined,
  );

  await recordAudit({
    workspaceId: target.workspaceId,
    projectId: target.projectId,
    actorId: null,
    action: 'evidence.processed',
    targetType: 'evidence',
    targetId: evidenceId,
    meta: {
      pages: extracted.pageCount,
      chunks: chunks.length,
      emptyPages: extracted.emptyPages.length,
    },
  });
}
