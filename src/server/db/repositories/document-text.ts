import 'server-only';

import { withService, withServiceTransaction } from '@/server/db';
import type { Chunk } from '@/shared/processing/chunking';
import type { ExtractedPage } from '@/server/processing/extract-pdf';

/**
 * Storing what was read out of a document.
 *
 * Written by the worker, which acts for the system rather than a user, and in
 * one transaction: a document that ended up with pages but no chunks, or
 * chunks from two different runs, would be worse than one that was never
 * processed. Re-processing deletes first, so a retry replaces rather than
 * duplicates.
 */
export async function replaceDocumentText(input: {
  workspaceId: string;
  projectId: string;
  evidenceId: string;
  documentId: string;
  pageCount: number;
  pages: ExtractedPage[];
  chunks: Chunk[];
}): Promise<void> {
  await withServiceTransaction(async (db) => {
    await db.query('delete from document_chunks where document_id = $1', [input.documentId]);
    await db.query('delete from document_pages where document_id = $1', [input.documentId]);

    const pageIds = new Map<number, string>();

    for (const page of input.pages) {
      const row = await db.maybeOne<{ id: string }>(
        `insert into document_pages
           (workspace_id, project_id, document_id, pdf_page, printed_page, content, char_count)
         values ($1, $2, $3, $4, nullif($5, ''), $6, $7)
         returning id`,
        [
          input.workspaceId,
          input.projectId,
          input.documentId,
          page.pdfPage,
          page.printedPage ?? '',
          page.text,
          page.text.length,
        ],
      );

      if (row) pageIds.set(page.pdfPage, row.id);
    }

    for (const chunk of input.chunks) {
      await db.query(
        `insert into document_chunks
           (workspace_id, project_id, evidence_id, document_id, page_id, chunk_index,
            pdf_page, printed_page, char_start, char_end, content)
         values ($1, $2, $3, $4, $5, $6, $7, nullif($8, ''), $9, $10, $11)`,
        [
          input.workspaceId,
          input.projectId,
          input.evidenceId,
          input.documentId,
          pageIds.get(chunk.pdfPage) ?? null,
          chunk.chunkIndex,
          chunk.pdfPage,
          chunk.printedPage ?? '',
          chunk.charStart,
          chunk.charEnd,
          chunk.content,
        ],
      );
    }

    await db.query(
      `update documents
          set page_count = $2,
              has_text_layer = $3
        where id = $1`,
      [input.documentId, input.pageCount, input.chunks.length > 0],
    );

    await db.query('update evidence set page_count = $2 where id = $1', [
      input.evidenceId,
      input.pageCount,
    ]);
  });
}

export async function setProcessingStatus(
  evidenceId: string,
  status: string,
  error?: string,
): Promise<void> {
  await withServiceTransaction(async (db) => {
    await db.query(
      `update evidence
          set processing_status = $2,
              processing_error = nullif($3, '')
        where id = $1`,
      [evidenceId, status, error ?? ''],
    );
  });
}

/** What the worker needs to process one record. Service role: no user context. */
export async function readIngestTarget(evidenceId: string): Promise<{
  workspaceId: string;
  projectId: string;
  documentId: string;
  storagePath: string;
  mimeType: string | null;
} | null> {
  return withService(async (db) => {
    const row = await db.maybeOne<{
      workspace_id: string;
      project_id: string;
      document_id: string | null;
      storage_path: string | null;
      file_type: string | null;
    }>(
      `select e.workspace_id, e.project_id, d.id as document_id, e.storage_path, e.file_type
         from evidence e
         left join documents d
           on d.evidence_id = e.id and d.kind = 'primary' and d.deleted_at is null
        where e.id = $1 and e.deleted_at is null`,
      [evidenceId],
    );

    if (!row?.storage_path || !row.document_id) return null;

    return {
      workspaceId: row.workspace_id,
      projectId: row.project_id,
      documentId: row.document_id,
      storagePath: row.storage_path,
      mimeType: row.file_type,
    };
  });
}
