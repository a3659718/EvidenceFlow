'use client';

import type { PageViewport } from 'pdfjs-dist';

import type { Rect } from '@/shared/types/annotation';

/**
 * Turning a browser selection into rectangles the document owns.
 *
 * The browser gives client rectangles in CSS pixels, relative to the viewport,
 * at whatever zoom the reader happens to be using. Storing those would mean a
 * highlight made on a laptop lands somewhere else on a phone, and somewhere
 * else again after a zoom. So every rectangle is converted into **PDF user
 * space** — origin bottom-left, 1/72 inch units, the document's own
 * coordinates — which is the only frame that stays true.
 *
 * `viewport.convertToPdfPoint` does the inverse of the transform used to draw
 * the page, so this survives rotation and scaling.
 */
export function selectionToRects(
  selection: Selection,
  pageElement: HTMLElement,
  viewport: PageViewport,
): { rects: Rect[]; text: string } {
  const text = selection.toString().trim();
  if (!text || selection.rangeCount === 0) return { rects: [], text: '' };

  const pageBox = pageElement.getBoundingClientRect();
  const rects: Rect[] = [];

  for (let index = 0; index < selection.rangeCount; index += 1) {
    const range = selection.getRangeAt(index);

    for (const clientRect of Array.from(range.getClientRects())) {
      // Zero-area rectangles come from collapsed ranges at line ends.
      if (clientRect.width < 0.5 || clientRect.height < 0.5) continue;

      const left = clientRect.left - pageBox.left;
      const top = clientRect.top - pageBox.top;

      const [x1, y1] = viewport.convertToPdfPoint(left, top);
      const [x2, y2] = viewport.convertToPdfPoint(
        left + clientRect.width,
        top + clientRect.height,
      );

      rects.push({
        x: Math.min(x1, x2),
        y: Math.min(y1, y2),
        width: Math.abs(x2 - x1),
        height: Math.abs(y2 - y1),
      });
    }
  }

  return { rects: mergeAdjacent(rects), text };
}

/**
 * Collapses the many small rectangles a line of text produces into one per
 * line. Without it a paragraph selection stores a rectangle per word, which is
 * both wasteful and visibly ragged when drawn back.
 */
function mergeAdjacent(rects: Rect[]): Rect[] {
  const sorted = [...rects].sort((a, b) => b.y - a.y || a.x - b.x);
  const merged: Rect[] = [];

  for (const rect of sorted) {
    const previous = merged.at(-1);
    const sameLine =
      previous &&
      Math.abs(previous.y - rect.y) < rect.height * 0.5 &&
      Math.abs(previous.height - rect.height) < rect.height * 0.5 &&
      rect.x <= previous.x + previous.width + rect.height;

    if (sameLine && previous) {
      const right = Math.max(previous.x + previous.width, rect.x + rect.width);
      previous.x = Math.min(previous.x, rect.x);
      previous.width = right - previous.x;
      continue;
    }

    merged.push({ ...rect });
  }

  return merged;
}

/** The inverse: a stored rectangle positioned over the rendered page, in CSS pixels. */
export function rectToStyle(rect: Rect, viewport: PageViewport): {
  left: number;
  top: number;
  width: number;
  height: number;
} {
  const [x1, y1] = viewport.convertToViewportPoint(rect.x, rect.y);
  const [x2, y2] = viewport.convertToViewportPoint(
    rect.x + rect.width,
    rect.y + rect.height,
  );

  return {
    left: Math.min(x1, x2),
    top: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  };
}
