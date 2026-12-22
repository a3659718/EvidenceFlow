/**
 * Splitting a document into retrievable pieces.
 *
 * Two rules decide everything here:
 *
 * 1. **A chunk never spans a page.** Every chunk therefore has exactly one
 *    page number, and a citation built from it can say which page without
 *    guessing. A chunk straddling pages 11 and 12 could only be cited as
 *    "somewhere around page 11", which is not a citation.
 * 2. **Chunks overlap.** A sentence falling on a boundary would otherwise be
 *    retrievable from neither side.
 *
 * Pure and dependency-free, so the boundaries can be tested directly.
 */
export interface ChunkInput {
  pdfPage: number;
  printedPage: string | null;
  text: string;
}

export interface Chunk {
  chunkIndex: number;
  pdfPage: number;
  printedPage: string | null;
  charStart: number;
  charEnd: number;
  content: string;
}

export interface ChunkOptions {
  /** Target size in characters. Not tokens: this layer has no tokenizer. */
  size?: number;
  overlap?: number;
}

const DEFAULT_SIZE = 1_200;
const DEFAULT_OVERLAP = 150;

export function chunkPages(pages: ChunkInput[], options: ChunkOptions = {}): Chunk[] {
  const size = Math.max(200, options.size ?? DEFAULT_SIZE);
  const overlap = Math.min(Math.max(0, options.overlap ?? DEFAULT_OVERLAP), Math.floor(size / 2));

  const chunks: Chunk[] = [];
  let index = 0;

  for (const page of pages) {
    const text = page.text.trim();
    if (text.length === 0) continue;

    let start = 0;

    while (start < text.length) {
      const end = boundaryBefore(text, start, size);
      const content = text.slice(start, end).trim();

      if (content.length > 0) {
        chunks.push({
          chunkIndex: index,
          pdfPage: page.pdfPage,
          printedPage: page.printedPage,
          charStart: start,
          charEnd: end,
          content,
        });
        index += 1;
      }

      if (end >= text.length) break;
      start = Math.max(end - overlap, start + 1);
    }
  }

  return chunks;
}

/**
 * Where to cut.
 *
 * Prefers a paragraph break, then a sentence end, then a space, and only cuts
 * mid-word when a stretch offers none of those — which happens with Chinese
 * and Japanese, where words are not separated by spaces. Looking only in the
 * last quarter keeps a chunk from collapsing to almost nothing because a
 * convenient break appeared early.
 */
function boundaryBefore(text: string, start: number, size: number): number {
  const hardEnd = Math.min(start + size, text.length);
  if (hardEnd >= text.length) return text.length;

  const window = text.slice(start, hardEnd);
  const earliest = Math.floor(window.length * 0.75);

  for (const pattern of [/\n\s*\n/g, /[.!?。！？]\s*/g, /[\s\n]/g]) {
    let found = -1;
    let match: RegExpExecArray | null;

    pattern.lastIndex = 0;
    while ((match = pattern.exec(window)) !== null) {
      if (match.index >= earliest) found = match.index + match[0].length;
    }

    if (found > 0) return start + found;
  }

  return hardEnd;
}
