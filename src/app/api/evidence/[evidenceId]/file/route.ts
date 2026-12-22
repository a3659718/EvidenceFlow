import { errorResponse } from '@/server/http';
import { readEvidenceFile } from '@/server/services/evidence-upload';

/**
 * Downloading an evidence file.
 *
 * This is the local stand-in for a signed URL, and it is **not the same
 * thing**. A signed URL is a bearer credential the storage provider checks
 * without the application being involved; this is an authenticated request
 * that the application authorizes on every call. The hosted driver will issue
 * short-lived signed URLs instead (docs/SECURITY.md T3, docs/KNOWN_ISSUES.md).
 *
 * Authorization is RLS: the row only comes back for a member of an unlocked
 * project. The storage key never leaves the server.
 */
export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ evidenceId: string }> },
) {
  try {
    const { evidenceId } = await params;
    const file = await readEvidenceFile(evidenceId);

    return new Response(new Uint8Array(file.bytes), {
      headers: {
        // The sniffed type, not anything the uploader claimed, and `nosniff`
        // so the browser does not go looking for a better idea.
        'content-type': file.mimeType,
        'x-content-type-options': 'nosniff',
        // `attachment` until there is a viewer that needs otherwise (M7): a
        // document rendered inline runs in this origin.
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
        'content-length': String(file.bytes.byteLength),
        // Evidence is per-user and permission-dependent; no shared cache may
        // hold it.
        'cache-control': 'no-store, private',
        'content-security-policy': "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
