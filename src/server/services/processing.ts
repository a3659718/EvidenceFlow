import 'server-only';

import { readEvidenceDetail } from '@/server/db/repositories/evidence';
import {
  enqueueIngestJob,
  listJobsForProject,
  transitionJob,
} from '@/server/db/repositories/jobs';
import { AppError } from '@/server/errors';
import { requireProjectWriter, requireUnlocked } from '@/server/guards';
import type { JobSummary } from '@/shared/types/job';

/**
 * What the processing queue looks like to a person, and the two things they
 * can do about it: ask again, or stop asking.
 */
export async function listProjectJobs(projectId: string): Promise<JobSummary[]> {
  const access = await requireUnlocked(projectId);
  return listJobsForProject(access.identity.userId, projectId);
}

/**
 * Queues a document for processing again.
 *
 * Used after a failure, and for a record uploaded before processing existed.
 * The previous pages and chunks are replaced rather than added to, so a retry
 * cannot leave two runs' output mixed together.
 */
export async function reprocessEvidence(
  projectId: string,
  evidenceId: string,
): Promise<JobSummary> {
  const access = await requireProjectWriter(projectId);
  const detail = await readEvidenceDetail(access.identity.userId, evidenceId);

  if (!detail || detail.projectId !== projectId) {
    throw new AppError('NOT_FOUND', 'Evidence not found.');
  }

  if (!detail.hasFile) {
    throw new AppError('CONFLICT', 'noFileToProcess');
  }

  return enqueueIngestJob(access.identity.userId, {
    workspaceId: detail.workspaceId,
    projectId,
    evidenceId,
  });
}

/**
 * Cancels a job.
 *
 * Only from `queued` or `running`, and cancelling is terminal — a cancel the
 * system could undo on its own would not be a cancel. A job already running
 * finishes its current document; stopping mid-write would leave a document
 * half-processed, which is worse than one extra document being read.
 */
export async function cancelJob(projectId: string, jobId: string): Promise<void> {
  const access = await requireProjectWriter(projectId);

  const moved = await transitionJob(access.identity.userId, jobId, 'cancelled', [
    'queued',
    'running',
  ]);

  if (!moved) throw new AppError('CONFLICT', 'jobAlreadyFinished');
}
