/**
 * The processing state machine.
 *
 * Written out as data rather than scattered through `if` statements, so the
 * allowed transitions can be read in one place and tested exhaustively — which
 * is the acceptance criterion for M8.
 */
export const JOB_STATUSES = ['queued', 'running', 'succeeded', 'failed', 'cancelled'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/**
 * `failed → queued` is a retry; `cancelled` is terminal, because a cancel the
 * system could undo on its own is not a cancel. `running → queued` is how a
 * job abandoned by a dead worker comes back (migration 0018).
 */
const TRANSITIONS: Record<JobStatus, readonly JobStatus[]> = {
  queued: ['running', 'cancelled'],
  running: ['succeeded', 'failed', 'cancelled', 'queued'],
  succeeded: [],
  failed: ['queued'],
  cancelled: [],
};

export function canTransition(from: JobStatus, to: JobStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function allowedTransitions(from: JobStatus): readonly JobStatus[] {
  return TRANSITIONS[from];
}

/** How many times a job is retried before it is left alone. */
export const MAX_JOB_ATTEMPTS = 3;

/**
 * The evidence record's own processing state, which is what the UI shows.
 * Narrower than the job's: a reader does not care that a worker claimed a row.
 */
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

export type ProcessingStatus = (typeof PROCESSING_STATUSES)[number];

export interface JobSummary {
  id: string;
  projectId: string;
  jobType: string;
  status: JobStatus;
  progress: number;
  attempts: number;
  error: string | null;
  evidenceIds: string[];
  createdAt: string;
  finishedAt: string | null;
}
