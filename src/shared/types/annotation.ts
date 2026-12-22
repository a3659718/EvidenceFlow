import { z } from 'zod';

/**
 * Highlights and the citations made from them.
 *
 * A highlight records *where* on a page it sits, as rectangles in PDF user
 * space (origin bottom-left, units 1/72 inch) rather than screen pixels. Screen
 * coordinates depend on the zoom and the device the person happened to use;
 * the same highlight has to land in the same place on a phone a year later.
 */
export const ANNOTATION_KINDS = ['highlight', 'note', 'region', 'redaction_marker'] as const;
export type AnnotationKind = (typeof ANNOTATION_KINDS)[number];

export const HIGHLIGHT_COLORS = ['amber', 'green', 'blue', 'pink'] as const;
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

/** A rectangle in PDF user space: x, y from the bottom-left, then width/height. */
export const rectSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().positive(),
  height: z.number().finite().positive(),
});

export type Rect = z.infer<typeof rectSchema>;

export const createAnnotationSchema = z.object({
  /**
   * Stated explicitly rather than derived from the evidence record, so the
   * project's guards can run **before** anything is looked up. Deriving it
   * meant a locked project answered "not found" — its rows are invisible to
   * RLS — when the honest answer is "locked, here is the unlock screen".
   */
  projectId: z.uuid(),
  evidenceId: z.uuid(),
  pdfPage: z.number().int().min(1).max(50_000),
  color: z.enum(HIGHLIGHT_COLORS).default('amber'),
  rects: z.array(rectSchema).min(1).max(200),
  /**
   * The text the user selected. Bounded because it is document content being
   * copied into a row, and an unbounded copy is a way to fill a database with
   * one selection.
   */
  selectedText: z.string().max(10_000),
  body: z.string().max(4_000).optional(),
});

export type CreateAnnotationInput = z.infer<typeof createAnnotationSchema>;

export interface AnnotationSummary {
  id: string;
  evidenceId: string;
  pdfPage: number;
  color: HighlightColor;
  rects: Rect[];
  selectedText: string;
  body: string | null;
  createdAt: string;
  /** True when a citation already points at this highlight. */
  hasCitation: boolean;
}

export const createCitationSchema = z.object({
  projectId: z.uuid(),
  annotationId: z.uuid(),
  /**
   * The page number printed on the document, when it differs from the physical
   * one. Free text: documents number themselves in every imaginable way, and
   * forcing an integer would quietly discard "ii" or "A-3".
   */
  printedPage: z.string().trim().max(40).optional(),
});

export interface CitationSummary {
  id: string;
  evidenceId: string;
  evidenceNumber: string;
  annotationId: string | null;
  pdfPage: number | null;
  printedPage: string | null;
  quote: string | null;
  label: string;
  createdAt: string;
}

/**
 * The citation's human-readable label.
 *
 * Built from the record's own fields — never from anything a model produced.
 * Both page numbers appear when they differ, because "page 12" means two
 * different things to the person holding the paper and the person scrolling
 * the file (docs/PRD.md §4.3).
 */
export function citationLabel(input: {
  evidenceNumber: string;
  pdfPage: number | null;
  printedPage?: string | null;
}): string {
  const parts = [input.evidenceNumber];

  if (input.pdfPage !== null) parts.push(`PDF p.${input.pdfPage}`);
  if (input.printedPage) parts.push(`印刷頁 ${input.printedPage}`);

  return `[${parts.join(', ')}]`;
}
