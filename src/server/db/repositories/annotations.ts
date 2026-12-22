import 'server-only';

import { withUser } from '@/server/db';
import { AppError } from '@/server/errors';
import type {
  AnnotationSummary,
  CitationSummary,
  CreateAnnotationInput,
  Rect,
} from '@/shared/types/annotation';

/**
 * Highlights and citations.
 *
 * Both live beside the document and never touch it: the stored file is read
 * only, and a highlight is a row that records where it sits. That is what lets
 * the original's hash stay the same for the life of the record
 * (docs/SECURITY.md §3.3).
 */

interface AnnotationRow {
  id: string;
  evidence_id: string;
  pdf_page: number;
  color: AnnotationSummary['color'];
  rects: Rect[] | null;
  selected_text: string | null;
  body: string | null;
  created_at: string;
  has_citation: boolean;
}

function toAnnotation(row: AnnotationRow): AnnotationSummary {
  return {
    id: row.id,
    evidenceId: row.evidence_id,
    pdfPage: row.pdf_page,
    color: row.color,
    rects: Array.isArray(row.rects) ? row.rects : [],
    selectedText: row.selected_text ?? '',
    body: row.body,
    createdAt: row.created_at,
    hasCitation: row.has_citation,
  };
}

const ANNOTATION_SELECT = `
  select a.id,
         a.evidence_id,
         a.pdf_page,
         a.color,
         a.rects,
         a.selected_text,
         a.body,
         to_char(a.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at,
         exists (select 1 from citations c where c.annotation_id = a.id) as has_citation
    from annotations a
`;

export async function listAnnotations(
  userId: string,
  evidenceId: string,
): Promise<AnnotationSummary[]> {
  return withUser(userId, async (db) => {
    const rows = await db.query<AnnotationRow>(
      `${ANNOTATION_SELECT}
        where a.evidence_id = $1 and a.deleted_at is null
        order by a.pdf_page, a.created_at`,
      [evidenceId],
    );

    return rows.map(toAnnotation);
  });
}

export async function insertAnnotation(
  userId: string,
  input: CreateAnnotationInput & { projectId: string; workspaceId: string; documentId: string | null },
): Promise<AnnotationSummary> {
  return withUser(userId, async (db) => {
    const row = await db.maybeOne<AnnotationRow>(
      `with inserted as (
         insert into annotations
           (workspace_id, project_id, evidence_id, document_id, pdf_page, kind,
            color, rects, selected_text, body, created_by)
         values ($1, $2, $3, $4, $5, 'highlight', $6, $7::jsonb, $8, nullif($9, ''), auth.uid())
         returning *
       )
       select id, evidence_id, pdf_page, color, rects, selected_text, body,
              to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at,
              false as has_citation
         from inserted`,
      [
        input.workspaceId,
        input.projectId,
        input.evidenceId,
        input.documentId,
        input.pdfPage,
        input.color,
        JSON.stringify(input.rects),
        input.selectedText,
        input.body ?? '',
      ],
    );

    if (!row) throw new AppError('FORBIDDEN', 'Could not save the highlight.');

    return toAnnotation(row);
  });
}

export async function deleteAnnotation(userId: string, annotationId: string): Promise<void> {
  await withUser(userId, async (db) => {
    const rows = await db.query(
      `update annotations
          set deleted_at = now()
        where id = $1 and deleted_at is null
        returning id`,
      [annotationId],
    );

    if (rows.length === 0) throw new AppError('NOT_FOUND', 'Highlight not found.');
  });
}

/** The annotation plus the project it belongs to, for authorization. */
export async function readAnnotationContext(
  userId: string,
  annotationId: string,
): Promise<{
  projectId: string;
  workspaceId: string;
  evidenceId: string;
  evidenceNumber: string;
  documentId: string | null;
  pdfPage: number | null;
  selectedText: string | null;
} | null> {
  return withUser(userId, async (db) => {
    const row = await db.maybeOne<{
      project_id: string;
      workspace_id: string;
      evidence_id: string;
      evidence_number: string;
      document_id: string | null;
      pdf_page: number | null;
      selected_text: string | null;
    }>(
      `select a.project_id, a.workspace_id, a.evidence_id, e.evidence_number,
              a.document_id, a.pdf_page, a.selected_text
         from annotations a
         join evidence e on e.id = a.evidence_id
        where a.id = $1 and a.deleted_at is null`,
      [annotationId],
    );

    if (!row) return null;

    return {
      projectId: row.project_id,
      workspaceId: row.workspace_id,
      evidenceId: row.evidence_id,
      evidenceNumber: row.evidence_number,
      documentId: row.document_id,
      pdfPage: row.pdf_page,
      selectedText: row.selected_text,
    };
  });
}

interface CitationRow {
  id: string;
  evidence_id: string;
  evidence_number: string;
  annotation_id: string | null;
  pdf_page: number | null;
  printed_page: string | null;
  quote: string | null;
  label: string | null;
  created_at: string;
}

function toCitation(row: CitationRow): CitationSummary {
  return {
    id: row.id,
    evidenceId: row.evidence_id,
    evidenceNumber: row.evidence_number,
    annotationId: row.annotation_id,
    pdfPage: row.pdf_page,
    printedPage: row.printed_page,
    quote: row.quote,
    label: row.label ?? '',
    createdAt: row.created_at,
  };
}

export async function listCitations(
  userId: string,
  evidenceId: string,
): Promise<CitationSummary[]> {
  return withUser(userId, async (db) => {
    const rows = await db.query<CitationRow>(
      `select c.id, c.evidence_id, e.evidence_number, c.annotation_id, c.pdf_page,
              c.printed_page, c.quote, c.label,
              to_char(c.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
         from citations c
         join evidence e on e.id = c.evidence_id
        where c.evidence_id = $1
        order by c.pdf_page nulls last, c.created_at`,
      [evidenceId],
    );

    return rows.map(toCitation);
  });
}

export async function insertCitation(
  userId: string,
  input: {
    workspaceId: string;
    projectId: string;
    evidenceId: string;
    documentId: string | null;
    annotationId: string;
    pdfPage: number | null;
    printedPage: string | null;
    quote: string;
    label: string;
  },
): Promise<CitationSummary> {
  return withUser(userId, async (db) => {
    const row = await db.maybeOne<CitationRow>(
      `with inserted as (
         insert into citations
           (workspace_id, project_id, evidence_id, document_id, annotation_id,
            pdf_page, printed_page, quote, label, created_by)
         values ($1, $2, $3, $4, $5, $6, nullif($7, ''), $8, $9, auth.uid())
         returning *
       )
       select i.id, i.evidence_id, e.evidence_number, i.annotation_id, i.pdf_page,
              i.printed_page, i.quote, i.label,
              to_char(i.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
         from inserted i
         join evidence e on e.id = i.evidence_id`,
      [
        input.workspaceId,
        input.projectId,
        input.evidenceId,
        input.documentId,
        input.annotationId,
        input.pdfPage,
        input.printedPage ?? '',
        input.quote,
        input.label,
      ],
    );

    if (!row) throw new AppError('FORBIDDEN', 'Could not save the citation.');

    return toCitation(row);
  });
}
