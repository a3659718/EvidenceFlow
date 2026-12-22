import { describe, expect, it } from 'vitest';

import {
  ACCEPTED_EXTENSIONS,
  checkFile,
  extensionOf,
} from '@/shared/files/accepted-types';

/**
 * Acceptance criterion S9 (docs/ACCEPTANCE_CRITERIA.md §2): a file is what its
 * bytes say it is, not what its name or the browser claims.
 */
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);
const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);
const ELF = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0, 0, 0, 0]);
const TEXT = new TextEncoder().encode('第一頁\nplain text\n');

describe('accepted file types', () => {
  it('accepts each whitelisted kind by its signature', () => {
    expect(checkFile('contract.pdf', PDF)).toMatchObject({
      ok: true,
      kind: { mime: 'application/pdf' },
    });
    expect(checkFile('scan.png', PNG)).toMatchObject({ ok: true, kind: { mime: 'image/png' } });
    expect(checkFile('photo.jpg', JPEG)).toMatchObject({ ok: true, kind: { mime: 'image/jpeg' } });
    expect(checkFile('photo.jpeg', JPEG)).toMatchObject({ ok: true });
    expect(checkFile('shot.webp', WEBP)).toMatchObject({ ok: true, kind: { mime: 'image/webp' } });
    expect(checkFile('notes.txt', TEXT)).toMatchObject({ ok: true, kind: { mime: 'text/plain' } });
    expect(checkFile('notes.md', TEXT)).toMatchObject({ ok: true, kind: { mime: 'text/markdown' } });
  });

  /** The attack the extension check exists for. */
  it('refuses a file whose extension disagrees with its contents', () => {
    expect(checkFile('invoice.pdf', PNG)).toEqual({ ok: false, reason: 'extensionMismatch' });
    expect(checkFile('photo.png', PDF)).toEqual({ ok: false, reason: 'extensionMismatch' });
    expect(checkFile('report.pdf', ZIP)).toEqual({ ok: false, reason: 'unsupportedType' });
  });

  it('refuses types that are not on the whitelist, whatever they are named', () => {
    expect(checkFile('payload.exe', ELF)).toEqual({ ok: false, reason: 'unsupportedType' });
    expect(checkFile('archive.zip', ZIP)).toEqual({ ok: false, reason: 'unsupportedType' });
    // A .docx is a zip; accepting it would mean promising an inspection this
    // product does not do.
    expect(checkFile('brief.docx', ZIP)).toEqual({ ok: false, reason: 'unsupportedType' });
  });

  it('refuses binary content wearing a text extension', () => {
    // The NUL byte is what gives it away before the UTF-8 check even runs.
    expect(checkFile('notes.txt', ELF)).toEqual({ ok: false, reason: 'unsupportedType' });
    expect(checkFile('notes.txt', new Uint8Array([0xff, 0xfe, 0x41]))).toEqual({
      ok: false,
      reason: 'unsupportedType',
    });
  });

  it('refuses an empty file and a name with no extension', () => {
    expect(checkFile('empty.pdf', new Uint8Array())).toEqual({ ok: false, reason: 'emptyFile' });
    expect(checkFile('README', TEXT)).toEqual({ ok: false, reason: 'noExtension' });
    expect(checkFile('.hidden', TEXT)).toEqual({ ok: false, reason: 'noExtension' });
    expect(checkFile('trailing.', TEXT)).toEqual({ ok: false, reason: 'noExtension' });
  });

  it('reads the last extension, not the first', () => {
    expect(extensionOf('report.v2.final.pdf')).toBe('pdf');
    // The double-extension trick: what matters is the one the OS would use.
    expect(extensionOf('invoice.pdf.exe')).toBe('exe');
    expect(checkFile('invoice.pdf.exe', PDF)).toEqual({ ok: false, reason: 'extensionMismatch' });
  });

  it('is case insensitive about extensions', () => {
    expect(checkFile('SCAN.PDF', PDF)).toMatchObject({ ok: true });
    expect(checkFile('Photo.JPEG', JPEG)).toMatchObject({ ok: true });
  });

  it('exposes every extension it accepts, for the file picker', () => {
    expect(ACCEPTED_EXTENSIONS).toContain('pdf');
    expect(ACCEPTED_EXTENSIONS).not.toContain('exe');
    expect(ACCEPTED_EXTENSIONS).not.toContain('docx');
  });
});
