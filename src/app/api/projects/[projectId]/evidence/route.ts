import { assertSameOrigin, errorResponse, json } from '@/server/http';
import { uploadEvidenceFile } from '@/server/services/evidence-upload';
import { maxUploadBytes } from '@/server/storage';

/**
 * Uploading a file into a project.
 *
 * A route handler rather than a server action, for one practical reason: a
 * server action's request body is capped well below the file sizes this has to
 * accept, and raising that cap applies to every action in the app. The cost is
 * that the Origin check Next does for actions has to be done explicitly here.
 *
 * One file per request. Batches are the client's job, which is what lets it
 * show real per-file progress and retry a single failure instead of the whole
 * set.
 */
export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  try {
    await assertSameOrigin();

    const { projectId } = await params;

    // Refuse on the declared length before reading anything: a body that says
    // it is 4 GB should not be read to find out.
    const declaredLength = Number(request.headers.get('content-length') ?? '0');
    if (declaredLength > maxUploadBytes() * 1.05) {
      return json(
        { error: { code: 'VALIDATION_FAILED', message: 'fileTooLarge' } },
        413,
      );
    }

    const form = await request.formData();
    const file = form.get('file');

    if (!(file instanceof File)) {
      return json({ error: { code: 'VALIDATION_FAILED', message: 'noFile' } }, 400);
    }

    const outcome = await uploadEvidenceFile({
      projectId,
      filename: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      declaredMime: file.type || undefined,
    });

    return json(outcome, outcome.status === 'stored' ? 201 : 200);
  } catch (error) {
    return errorResponse(error);
  }
}
