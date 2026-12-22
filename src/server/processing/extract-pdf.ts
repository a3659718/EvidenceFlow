import 'server-only';

/**
 * Reading the text out of a PDF.
 *
 * PDF.js's legacy build is the one that runs under Node: the default build
 * expects browser globals (`DOMMatrix` and friends) that Node does not have.
 * Only `getTextContent` is used, which parses the content stream and never
 * rasterises anything, so no fonts are needed — PDF.js warns about
 * `standardFontDataUrl` and the warning is correct to ignore here.
 *
 * What this does **not** do is OCR. A scanned page carries no text at all, and
 * this returns an empty page for it rather than inventing one. That
 * distinction is carried through to the UI, because "we found nothing" and
 * "there is nothing to find" are different statements (M12 adds OCR).
 */
export interface ExtractedPage {
  pdfPage: number;
  text: string;
  /** Best guess at the number printed on the page, when one is recognisable. */
  printedPage: string | null;
}

export interface ExtractedDocument {
  pageCount: number;
  pages: ExtractedPage[];
  /** Pages that yielded no text at all — almost always scans awaiting OCR. */
  emptyPages: number[];
}

/** A page of a long document is still a page; this only bounds absurd inputs. */
const MAX_PAGES = 2_000;

export async function extractPdfText(bytes: Uint8Array): Promise<ExtractedDocument> {
  // Imported here rather than at module scope: it is a large dependency that
  // only the processing path needs, and the request path should not pay for it.
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

  const doc = await pdfjs.getDocument({
    data: bytes,
    useSystemFonts: false,
    disableAutoFetch: true,
    disableStream: true,
    enableXfa: false,
  }).promise;

  try {
    const pageCount = Math.min(doc.numPages, MAX_PAGES);
    const pages: ExtractedPage[] = [];
    const emptyPages: number[] = [];

    // Sequential: PDF.js keeps per-page state, and reading a long document in
    // parallel costs memory without finishing sooner.
    for (let number = 1; number <= pageCount; number += 1) {
      const page = await doc.getPage(number);
      const content = await page.getTextContent();

      const text = joinItems(content.items);
      if (text.trim().length === 0) emptyPages.push(number);

      pages.push({ pdfPage: number, text, printedPage: printedPageOf(text) });
      page.cleanup();
    }

    return { pageCount: doc.numPages, pages, emptyPages };
  } finally {
    await doc.loadingTask.destroy();
  }
}

/**
 * Joins the text runs PDF.js reports.
 *
 * A PDF has no notion of a line: it has positioned runs. PDF.js marks the ones
 * that ended a line with `hasEOL`, which is the only hint available without
 * re-deriving layout from coordinates, so that is what is used.
 */
function joinItems(items: unknown[]): string {
  let out = '';

  for (const item of items) {
    if (typeof item !== 'object' || item === null || !('str' in item)) continue;

    const run = item as { str: string; hasEOL?: boolean };
    out += run.str;
    if (run.hasEOL) out += '\n';
  }

  return out.replace(/[ \t]+\n/g, '\n').trim();
}

/**
 * Looks for a page number printed on the page itself.
 *
 * Deliberately conservative: only a short line, at the very top or bottom,
 * that is a bare number or a Roman numeral. Guessing harder would mean putting
 * a number on a citation that the document does not actually carry, and a
 * citation that cites the wrong page is worse than one that cites none
 * (docs/PRD.md §7).
 */
function printedPageOf(text: string): string | null {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) return null;

  const candidates = [lines.at(-1), lines[0]];

  for (const line of candidates) {
    if (!line || line.length > 12) continue;

    const bare = /^(?:[-–—]\s*)?(\d{1,4}|[ivxlcdm]{1,8})(?:\s*[-–—])?$/i.exec(line);
    if (bare?.[1]) return bare[1];
  }

  return null;
}
