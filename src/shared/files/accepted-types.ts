/**
 * What may be uploaded, and how that is decided.
 *
 * The browser's `file.type` is a claim, not evidence: it comes from the client
 * and is trivially set to anything. So the type is decided by reading the
 * first bytes of the file, and the extension only has to *agree* with what was
 * found. A .pdf that is really a zip is refused, and so is a real PDF named
 * .png (docs/SECURITY.md T9).
 *
 * This file has no imports on purpose — it is pure, so the whitelist can be
 * tested on its own without a database or a request.
 *
 * It lives in `shared` rather than `server` because both sides need it: the
 * server decides with it, and the file picker's `accept` attribute is built
 * from it. A client component reaching into `@/server/**` for this would be
 * the boundary crossing the lint rules exist to stop.
 */

export interface FileKind {
  /** Canonical mime type, decided here and never taken from the client. */
  mime: string;
  extensions: readonly string[];
  /** Bytes the file must start with. Absent for text, which is checked by decoding. */
  magic?: readonly (readonly number[])[];
  /** Extra check at a fixed offset, for container formats like WebP. */
  at?: { offset: number; bytes: readonly number[] };
}

/**
 * The first version's whitelist (docs/SECURITY.md §3.3).
 *
 * Office documents are deliberately absent: they are zip containers that can
 * carry macros and external references, and accepting them would mean
 * promising a level of inspection this product does not do yet.
 */
export const ACCEPTED_KINDS: readonly FileKind[] = [
  { mime: 'application/pdf', extensions: ['pdf'], magic: [[0x25, 0x50, 0x44, 0x46]] },
  { mime: 'image/png', extensions: ['png'], magic: [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]] },
  { mime: 'image/jpeg', extensions: ['jpg', 'jpeg'], magic: [[0xff, 0xd8, 0xff]] },
  {
    mime: 'image/webp',
    extensions: ['webp'],
    magic: [[0x52, 0x49, 0x46, 0x46]],
    at: { offset: 8, bytes: [0x57, 0x45, 0x42, 0x50] },
  },
  { mime: 'text/plain', extensions: ['txt'] },
  { mime: 'text/markdown', extensions: ['md', 'markdown'] },
];

export const ACCEPTED_EXTENSIONS: readonly string[] = ACCEPTED_KINDS.flatMap(
  (kind) => kind.extensions,
);

/** For the file picker's `accept`. A convenience, never a control. */
export const ACCEPT_ATTRIBUTE = ACCEPTED_EXTENSIONS.map((ext) => `.${ext}`).join(',');

export type RejectionReason =
  | 'emptyFile'
  | 'unsupportedType'
  | 'extensionMismatch'
  | 'noExtension';

export type FileCheck =
  | { ok: true; kind: FileKind }
  | { ok: false; reason: RejectionReason };

export function extensionOf(filename: string): string | null {
  // `lastIndexOf` rather than split, so "report.v2.final.pdf" reads as pdf.
  const dot = filename.lastIndexOf('.');
  if (dot <= 0 || dot === filename.length - 1) return null;

  return filename.slice(dot + 1).toLowerCase();
}

function startsWith(bytes: Uint8Array, prefix: readonly number[]): boolean {
  if (bytes.length < prefix.length) return false;
  return prefix.every((byte, index) => bytes[index] === byte);
}

function matchesAt(bytes: Uint8Array, offset: number, expected: readonly number[]): boolean {
  if (bytes.length < offset + expected.length) return false;
  return expected.every((byte, index) => bytes[offset + index] === byte);
}

/**
 * Whether the bytes look like text.
 *
 * A NUL byte is the giveaway for binary content wearing a .txt extension;
 * `TextDecoder` with `fatal` then rejects anything that is not valid UTF-8.
 * This is not a guarantee of harmlessness — it is a guarantee that the file is
 * what its extension says, which is the question being asked here.
 */
function looksLikeText(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;

  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/**
 * Decides a file's type from its first bytes and checks the name agrees.
 *
 * `head` only needs the first few hundred bytes for the signature; the text
 * check is more honest with the whole file, so callers pass everything they
 * have when the file is small.
 */
export function checkFile(filename: string, head: Uint8Array): FileCheck {
  if (head.length === 0) return { ok: false, reason: 'emptyFile' };

  const extension = extensionOf(filename);
  if (!extension) return { ok: false, reason: 'noExtension' };

  const sniffed = ACCEPTED_KINDS.find((kind) => {
    if (!kind.magic) return false;
    if (!kind.magic.some((prefix) => startsWith(head, prefix))) return false;
    if (kind.at && !matchesAt(head, kind.at.offset, kind.at.bytes)) return false;
    return true;
  });

  if (sniffed) {
    return sniffed.extensions.includes(extension)
      ? { ok: true, kind: sniffed }
      : { ok: false, reason: 'extensionMismatch' };
  }

  // No binary signature matched. The only remaining possibilities are the text
  // kinds, and only if the extension claims one of them.
  const textKind = ACCEPTED_KINDS.find(
    (kind) => !kind.magic && kind.extensions.includes(extension),
  );

  if (textKind && looksLikeText(head)) return { ok: true, kind: textKind };

  return { ok: false, reason: 'unsupportedType' };
}
