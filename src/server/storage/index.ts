import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { serverEnv } from '@/server/env';

/**
 * Object storage for uploaded evidence.
 *
 * The local driver writes to a directory outside the repository. The hosted
 * driver will use a private Supabase bucket with short-lived signed URLs; this
 * module is the seam, so that the rest of the application only ever deals in
 * opaque storage keys (docs/ARCHITECTURE.md ADR 11).
 *
 * **The key is generated here, never derived from the uploaded filename.** A
 * filename is attacker-controlled text; letting it reach a path is how
 * `../../etc/passwd` and `CON.pdf` become someone else's problem. The original
 * name is kept as a column, for display only.
 */

const KEY_PATTERN =
  /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/i;

export interface StoredObject {
  key: string;
  sha256: string;
  size: number;
}

function filesRoot(): string {
  const configured = serverEnv().EF_LOCAL_FILES_DIR;
  return path.resolve(process.cwd(), configured);
}

/**
 * Turns a key into a path, refusing anything that is not a key we issued.
 *
 * Checked on the way out as well as the way in: a key reaching here comes from
 * a database row, and a row is only as trustworthy as everything that has ever
 * written to it.
 */
function pathForKey(key: string): string {
  if (!KEY_PATTERN.test(key)) {
    throw new Error('Refusing a storage key that this application did not issue.');
  }

  const resolved = path.resolve(filesRoot(), key);

  // Belt and braces: even with the pattern above, never leave the root.
  if (!resolved.startsWith(filesRoot() + path.sep)) {
    throw new Error('Refusing a storage key that escapes the files directory.');
  }

  return resolved;
}

export function newStorageKey(workspaceId: string, projectId: string): string {
  return `${workspaceId}/${projectId}/${randomUUID()}`;
}

export async function putObject(key: string, bytes: Uint8Array): Promise<StoredObject> {
  const target = pathForKey(key);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes);

  return {
    key,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    size: bytes.byteLength,
  };
}

export async function readObject(key: string): Promise<Buffer> {
  return readFile(pathForKey(key));
}

/**
 * Removes an object.
 *
 * Used to undo a write whose database row did not land. Failure is swallowed:
 * the caller is already handling an error, and a stray file is a smaller
 * problem than losing the reason for it.
 */
export async function deleteObject(key: string): Promise<void> {
  try {
    await rm(pathForKey(key), { force: true });
  } catch (error) {
    console.error('Could not remove an orphaned storage object.', error);
  }
}

/** Largest accepted upload, in bytes. */
export function maxUploadBytes(): number {
  return serverEnv().EF_MAX_UPLOAD_MB * 1024 * 1024;
}
