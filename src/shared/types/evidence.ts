export const VERIFICATION_STATUSES = [
  'unverified',
  'verified',
  'disputed',
  'superseded',
] as const;

export const PROCESSING_STATUSES = [
  'pending',
  'uploading',
  'uploaded',
  'processing',
  'ocr_processing',
  'ai_analysis',
  'review_required',
  'completed',
  'failed',
] as const;

export const DATE_PRECISIONS = ['year', 'month', 'day', 'unknown'] as const;

export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];
export type ProcessingStatus = (typeof PROCESSING_STATUSES)[number];
export type DatePrecision = (typeof DATE_PRECISIONS)[number];

export interface EvidenceSummary {
  id: string;
  projectId: string;
  evidenceNumber: string;
  title: string;
  fileType: string | null;
  fileSize: number | null;
  /**
   * Recorded precision of `documentDate`. A date known only to the year must
   * never be displayed as a full date — inventing day-level precision is
   * fabrication (docs/PRD.md §7).
   */
  documentDate: string | null;
  documentDatePrecision: DatePrecision;
  verificationStatus: VerificationStatus;
  processingStatus: ProcessingStatus;
  pageCount: number | null;
  /** True once a file is actually in storage. Nothing is uploaded before M6. */
  hasFile: boolean;
  caseCount: number;
  updatedAt: string;
}
