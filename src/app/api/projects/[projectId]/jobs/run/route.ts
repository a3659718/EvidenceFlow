import { requireProjectWriter } from '@/server/guards';
import { assertSameOrigin, errorResponse, json } from '@/server/http';
import { drainQueue } from '@/server/processing/ingest-worker';
import { requeueStalledJobs } from '@/server/db/repositories/jobs';

/**
 * Runs queued processing work.
 *
 * There is no worker process yet, so something has to ask. The browser does,
 * after an upload and from the retry button, which is honest about what this
 * is: work that happens while someone waits. A hosted deployment points a
 * scheduled function at the same queue and the rest is unchanged
 * (docs/KNOWN_ISSUES.md K27).
 *
 * Authorization is per project even though the queue is global: whoever asks
 * must be allowed to write *somewhere*, and the jobs themselves carry the
 * project their work belongs to.
 */
export const dynamic = 'force-dynamic';
// Extraction of a long PDF takes real time; the default would cut it short.
export const maxDuration = 120;

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  try {
    await assertSameOrigin();

    const { projectId } = await params;
    await requireProjectWriter(projectId);

    // A worker that died mid-job leaves a row in `running` for ever. Reviving
    // those first is what keeps one crash from stranding a document.
    const revived = await requeueStalledJobs();
    const result = await drainQueue();

    return json({ ...result, revived });
  } catch (error) {
    return errorResponse(error);
  }
}
