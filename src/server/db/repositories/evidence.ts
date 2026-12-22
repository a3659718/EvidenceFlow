import 'server-only';

import { withUser } from '@/server/db';
import type { EvidenceSummary } from '@/shared/types/evidence';

interface EvidenceRow {
  id: string;
  project_id: string;
  evidence_number: string;
  title: string;
  file_type: string | null;
  file_size: string | number | null;
  document_date: string | null;
  document_date_precision: EvidenceSummary['documentDatePrecision'];
  verification_status: EvidenceSummary['verificationStatus'];
  processing_status: EvidenceSummary['processingStatus'];
  page_count: number | null;
  has_file: boolean;
  case_count: number;
  updated_at: string;
}

function toSummary(row: EvidenceRow): EvidenceSummary {
  return {
    id: row.id,
    projectId: row.project_id,
    evidenceNumber: row.evidence_number,
    title: row.title,
    fileType: row.file_type,
    // bigint arrives as a string from the driver; Number would silently lose
    // precision above 2^53, which file sizes never reach, but parse explicitly
    // so the conversion is visible rather than implied.
    fileSize: row.file_size === null ? null : Number(row.file_size),
    documentDate: row.document_date,
    documentDatePrecision: row.document_date_precision,
    verificationStatus: row.verification_status,
    processingStatus: row.processing_status,
    pageCount: row.page_count,
    hasFile: row.has_file,
    caseCount: row.case_count,
    updatedAt: row.updated_at,
  };
}

/**
 * `storage_path` is deliberately not selected — it is a private storage key and
 * must never reach the browser. Downloads go through a short-lived signed URL
 * issued server-side (docs/SECURITY.md T3).
 */
const EVIDENCE_SELECT = `
  select e.id,
         e.project_id,
         e.evidence_number,
         e.title,
         e.file_type,
         e.file_size,
         to_char(e.document_date, 'YYYY-MM-DD') as document_date,
         e.document_date_precision,
         e.verification_status,
         e.processing_status,
         e.page_count,
         (e.storage_path is not null) as has_file,
         (select count(*)::int from evidence_case_links l
           where l.evidence_id = e.id) as case_count,
         to_char(e.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as updated_at
    from evidence e
`;

export async function listEvidence(
  userId: string,
  projectId: string,
  options: { caseId?: string; limit?: number } = {},
): Promise<EvidenceSummary[]> {
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 200);

  return withUser(userId, async (db) => {
    const rows = await db.query<EvidenceRow>(
      `${EVIDENCE_SELECT}
        where e.project_id = $1
          and e.deleted_at is null
          and ($2::uuid is null or exists (
                select 1 from evidence_case_links l
                 where l.evidence_id = e.id and l.case_id = $2::uuid))
        order by e.evidence_number
        limit $3`,
      [projectId, options.caseId ?? null, limit],
    );

    return rows.map(toSummary);
  });
}

export async function countEvidenceByStatus(
  userId: string,
  projectId: string,
): Promise<Record<string, number>> {
  return withUser(userId, async (db) => {
    const rows = await db.query<{ processing_status: string; n: number }>(
      `select processing_status, count(*)::int as n
         from evidence
        where project_id = $1 and deleted_at is null
        group by processing_status`,
      [projectId],
    );

    return Object.fromEntries(rows.map((row) => [row.processing_status, row.n]));
  });
}

/**
 * One evidence record with the document that carries its file.
 *
 * `storage_path` is absent here as everywhere: it is a private key and has no
 * business in anything a page renders (docs/SECURITY.md T3).
 */
export interface EvidenceDetail {
  id: string;
  projectId: string;
  workspaceId: string;
  evidenceNumber: string;
  title: string;
  mimeType: string | null;
  fileSize: number | null;
  sha256: string | null;
  documentId: string | null;
  pageCount: number | null;
  hasFile: boolean;
}

export async function readEvidenceDetail(
  userId: string,
  evidenceId: string,
): Promise<EvidenceDetail | null> {
  return withUser(userId, async (db) => {
    const row = await db.maybeOne<{
      id: string;
      project_id: string;
      workspace_id: string;
      evidence_number: string;
      title: string;
      file_type: string | null;
      file_size: string | number | null;
      sha256: string | null;
      document_id: string | null;
      page_count: number | null;
      has_file: boolean;
    }>(
      `select e.id,
              e.project_id,
              e.workspace_id,
              e.evidence_number,
              e.title,
              e.file_type,
              e.file_size,
              e.sha256,
              d.id as document_id,
              e.page_count,
              (e.storage_path is not null) as has_file
         from evidence e
         left join documents d
           on d.evidence_id = e.id and d.kind = 'primary' and d.deleted_at is null
        where e.id = $1 and e.deleted_at is null`,
      [evidenceId],
    );

    if (!row) return null;

    return {
      id: row.id,
      projectId: row.project_id,
      workspaceId: row.workspace_id,
      evidenceNumber: row.evidence_number,
      title: row.title,
      mimeType: row.file_type,
      fileSize: row.file_size === null ? null : Number(row.file_size),
      sha256: row.sha256,
      documentId: row.document_id,
      pageCount: row.page_count,
      hasFile: row.has_file,
    };
  });
}
