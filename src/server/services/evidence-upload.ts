import 'server-only';

import { createHash } from 'node:crypto';

import { recordAudit } from '@/server/audit';
import {
  findByHash,
  insertUploadedEvidence,
  readFileLocation,
} from '@/server/db/repositories/evidence-files';
import { enqueueIngestJob } from '@/server/db/repositories/jobs';
import { getProject } from '@/server/db/repositories/projects';
import { AppError } from '@/server/errors';
import { requireProjectWriter, requireUnlocked, requireUser } from '@/server/guards';
import { deleteObject, maxUploadBytes, newStorageKey, putObject, readObject } from '@/server/storage';
import { checkFile } from '@/shared/files/accepted-types';

/**
 * Bringing a file into a project.
 *
 * The order of operations is the interesting part. Authorize, then read the
 * bytes, then decide what the file *is* from those bytes, then hash, then look
 * for a duplicate, and only then write anything. Each step is cheap to do
 * before the expensive one, and nothing is stored until the file has earned it.
 */

/** Enough bytes for every signature in the whitelist, with room to spare. */
const SNIFF_BYTES = 512;

export type UploadOutcome =
  | { status: 'stored'; evidenceId: string; evidenceNumber: string }
  | { status: 'duplicate'; evidenceId: string; evidenceNumber: string; title: string };

export interface UploadInput {
  projectId: string;
  filename: string;
  bytes: Uint8Array;
  /** The browser's claim about the type. Recorded, never trusted. */
  declaredMime?: string | undefined;
}

export async function uploadEvidenceFile(input: UploadInput): Promise<UploadOutcome> {
  // Writer, and the project unlocked: putting a file into a locked project
  // would be writing to something you are not allowed to read.
  const access = await requireProjectWriter(input.projectId);

  if (input.bytes.byteLength === 0) {
    throw new AppError('VALIDATION_FAILED', 'emptyFile');
  }

  if (input.bytes.byteLength > maxUploadBytes()) {
    throw new AppError('VALIDATION_FAILED', 'fileTooLarge');
  }

  const filename = safeDisplayName(input.filename);

  // The whole file for a small one, the head for a large one: the text check
  // wants everything, the signature check only needs the start.
  const sample =
    input.bytes.byteLength <= 1024 * 1024 ? input.bytes : input.bytes.subarray(0, SNIFF_BYTES);

  const check = checkFile(filename, sample);
  if (!check.ok) {
    throw new AppError('VALIDATION_FAILED', check.reason);
  }

  const sha256 = createHash('sha256').update(input.bytes).digest('hex');

  // Hash before storing: an identical file already in this project needs no
  // second copy, and the person uploading it should be told which record it is
  // rather than quietly ending up with two.
  const existing = await findByHash(access.identity.userId, input.projectId, sha256);
  if (existing) {
    await recordAudit({
      projectId: input.projectId,
      actorId: access.identity.userId,
      action: 'evidence.duplicate_rejected',
      targetType: 'evidence',
      targetId: existing.id,
      meta: { sha256 },
    });

    return {
      status: 'duplicate',
      evidenceId: existing.id,
      evidenceNumber: existing.evidenceNumber,
      title: existing.title,
    };
  }

  const workspaceId = await workspaceOf(access.identity.userId, input.projectId);
  const key = newStorageKey(workspaceId, input.projectId);
  const stored = await putObject(key, input.bytes);

  try {
    const record = await insertUploadedEvidence(access.identity.userId, {
      projectId: input.projectId,
      workspaceId,
      title: titleFrom(filename),
      originalFilename: filename,
      mimeType: check.kind.mime,
      fileSize: stored.size,
      sha256: stored.sha256,
      storagePath: key,
    });

    // Queued rather than extracted inline: a 300-page PDF would otherwise
    // hold the upload request open, and a failure there would look like the
    // upload itself failing. The job is claimed and run separately.
    await enqueueIngestJob(access.identity.userId, {
      workspaceId,
      projectId: input.projectId,
      evidenceId: record.evidenceId,
    });

    await recordAudit({
      workspaceId,
      projectId: input.projectId,
      actorId: access.identity.userId,
      action: 'evidence.uploaded',
      targetType: 'evidence',
      targetId: record.evidenceId,
      // The hash is recorded; the bytes and the storage key are not.
      meta: { sha256, bytes: stored.size, mime: check.kind.mime },
    });

    return { status: 'stored', ...record };
  } catch (error) {
    // The rows did not land, so the object must not stay: an unreferenced file
    // is invisible to the application and would never be cleaned up.
    await deleteObject(key);
    throw error;
  }
}

/**
 * Reads a stored file for download.
 *
 * Authorization is the SELECT itself: `evidence` is behind RLS, which already
 * requires membership and an unlocked project, so a row that comes back is one
 * the caller may have. `requireUnlocked` runs first anyway to turn "locked"
 * into 423 rather than a bare 404.
 */
export async function readEvidenceFile(evidenceId: string): Promise<{
  bytes: Buffer;
  mimeType: string;
  filename: string;
}> {
  const identity = await requireUser();

  const location = await readFileLocation(identity.userId, evidenceId);
  if (!location) {
    throw new AppError('NOT_FOUND', 'Evidence not found.');
  }

  await requireUnlocked(location.projectId);

  const bytes = await readObject(location.storagePath);

  await recordAudit({
    workspaceId: location.workspaceId,
    projectId: location.projectId,
    actorId: identity.userId,
    action: 'evidence.downloaded',
    targetType: 'evidence',
    targetId: evidenceId,
  });

  return { bytes, mimeType: location.mimeType, filename: location.filename };
}

async function workspaceOf(userId: string, projectId: string): Promise<string> {
  const project = await getProject(userId, projectId);

  if (!project) throw new AppError('NOT_FOUND', 'Project not found.');

  return project.workspaceId;
}

/**
 * The filename as something safe to store and show.
 *
 * Path separators and control characters are removed rather than escaped: this
 * value is only ever displayed and put in a Content-Disposition header, and
 * neither needs them. The storage key is generated separately and owes nothing
 * to this string.
 */
function safeDisplayName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? raw;

  return (
    base
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .trim()
      .slice(0, 200) || 'upload'
  );
}

function titleFrom(filename: string): string {
  const dot = filename.lastIndexOf('.');
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  return stem.trim() || filename;
}
