import 'server-only';

import { withUser } from '@/server/db';
import { AppError } from '@/server/errors';

/**
 * Writes that bring a file into a project.
 *
 * The three rows an upload creates — the evidence record, its document and
 * that document's first version — are written in one transaction together
 * with the number allocation, so a crash cannot leave a number consumed by an
 * evidence record that does not exist, or a document with no version.
 */

export interface UploadRecordInput {
  projectId: string;
  workspaceId: string;
  title: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  sha256: string;
  storagePath: string;
}

export interface UploadRecord {
  evidenceId: string;
  evidenceNumber: string;
}

export async function insertUploadedEvidence(
  userId: string,
  input: UploadRecordInput,
): Promise<UploadRecord> {
  return withUser(userId, async (db) => {
    // Allocating the number inside this transaction is what makes concurrent
    // uploads safe: the row lock on project_numbering is held until commit, so
    // two uploads cannot read the same value (migration 0004).
    const numbered = await db.maybeOne<{ evidence_number: string }>(
      'select app.next_evidence_number($1) as evidence_number',
      [input.projectId],
    );

    if (!numbered) {
      throw new AppError('CONFLICT', 'Could not allocate an evidence number.');
    }

    const evidence = await db.maybeOne<{ id: string }>(
      `insert into evidence
         (workspace_id, project_id, evidence_number, title, original_filename,
          file_type, file_size, sha256, storage_path, processing_status, created_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'uploaded', auth.uid())
       returning id`,
      [
        input.workspaceId,
        input.projectId,
        numbered.evidence_number,
        input.title,
        input.originalFilename,
        input.mimeType,
        input.fileSize,
        input.sha256,
        input.storagePath,
      ],
    );

    if (!evidence) {
      throw new AppError('FORBIDDEN', 'Could not record the upload.');
    }

    const document = await db.maybeOne<{ id: string }>(
      `insert into documents (workspace_id, project_id, evidence_id, mime_type)
       values ($1, $2, $3, $4)
       returning id`,
      [input.workspaceId, input.projectId, evidence.id, input.mimeType],
    );

    if (!document) {
      throw new AppError('FORBIDDEN', 'Could not record the document.');
    }

    // Version 1 is the file as it arrived. Later versions are added beside it;
    // the original is never overwritten (docs/SECURITY.md §3.3).
    await db.query(
      `insert into document_versions
         (workspace_id, project_id, document_id, version, storage_path, sha256,
          file_size, note, created_by)
       values ($1, $2, $3, 1, $4, $5, $6, 'original upload', auth.uid())`,
      [
        input.workspaceId,
        input.projectId,
        document.id,
        input.storagePath,
        input.sha256,
        input.fileSize,
      ],
    );

    return { evidenceId: evidence.id, evidenceNumber: numbered.evidence_number };
  });
}

/**
 * An existing record for the same bytes in the same project.
 *
 * Scoped to the project on purpose: the same contract filed in two matters is
 * two pieces of evidence with their own numbers and annotations, and silently
 * merging them across projects would also leak that the other project holds
 * it.
 */
export async function findByHash(
  userId: string,
  projectId: string,
  sha256: string,
): Promise<{ id: string; evidenceNumber: string; title: string } | null> {
  return withUser(userId, async (db) => {
    const row = await db.maybeOne<{
      id: string;
      evidence_number: string;
      title: string;
    }>(
      `select id, evidence_number, title
         from evidence
        where project_id = $1 and sha256 = $2 and deleted_at is null
        order by created_at
        limit 1`,
      [projectId, sha256],
    );

    return row
      ? { id: row.id, evidenceNumber: row.evidence_number, title: row.title }
      : null;
  });
}

/**
 * Everything needed to serve a download, or null when the caller may not have
 * it — which RLS decides, not this query.
 */
export async function readFileLocation(
  userId: string,
  evidenceId: string,
): Promise<{
  projectId: string;
  workspaceId: string;
  storagePath: string;
  mimeType: string;
  filename: string;
  fileSize: number;
} | null> {
  return withUser(userId, async (db) => {
    const row = await db.maybeOne<{
      project_id: string;
      workspace_id: string;
      storage_path: string | null;
      file_type: string | null;
      original_filename: string | null;
      evidence_number: string;
      file_size: string | number | null;
    }>(
      `select project_id, workspace_id, storage_path, file_type,
              original_filename, evidence_number, file_size
         from evidence
        where id = $1 and deleted_at is null`,
      [evidenceId],
    );

    if (!row?.storage_path) return null;

    return {
      projectId: row.project_id,
      workspaceId: row.workspace_id,
      storagePath: row.storage_path,
      mimeType: row.file_type ?? 'application/octet-stream',
      filename: row.original_filename ?? `${row.evidence_number}`,
      fileSize: row.file_size === null ? 0 : Number(row.file_size),
    };
  });
}
