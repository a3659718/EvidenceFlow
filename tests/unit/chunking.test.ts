import { describe, expect, it } from 'vitest';

import { chunkPages } from '@/shared/processing/chunking';
import { canTransition, allowedTransitions, JOB_STATUSES } from '@/shared/types/job';

describe('page-aware chunking', () => {
  /**
   * The rule the whole citation story depends on: a chunk belongs to exactly
   * one page, so a citation built from it can name that page without guessing.
   */
  it('never lets a chunk span two pages', () => {
    const chunks = chunkPages(
      [
        { pdfPage: 11, printedPage: '9', text: 'alpha '.repeat(400) },
        { pdfPage: 12, printedPage: '10', text: 'beta '.repeat(400) },
      ],
      { size: 300, overlap: 40 },
    );

    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) {
      const onlyAlpha = chunk.content.includes('alpha') && !chunk.content.includes('beta');
      const onlyBeta = chunk.content.includes('beta') && !chunk.content.includes('alpha');
      expect(onlyAlpha || onlyBeta, 'a chunk mixed two pages').toBe(true);
    }
  });

  it('carries both page numbers onto every chunk', () => {
    const chunks = chunkPages([{ pdfPage: 11, printedPage: 'ii', text: 'x '.repeat(400) }], {
      size: 300,
    });

    expect(chunks.every((chunk) => chunk.pdfPage === 11)).toBe(true);
    expect(chunks.every((chunk) => chunk.printedPage === 'ii')).toBe(true);
  });

  it('overlaps, so a sentence on a boundary is still findable', () => {
    const text = `${'a'.repeat(280)} MIDDLE_PHRASE ${'b'.repeat(280)}`;
    const chunks = chunkPages([{ pdfPage: 1, printedPage: null, text }], {
      size: 300,
      overlap: 120,
    });

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.filter((chunk) => chunk.content.includes('MIDDLE_PHRASE')).length)
      .toBeGreaterThanOrEqual(1);
  });

  it('numbers chunks continuously across pages', () => {
    const chunks = chunkPages(
      [
        { pdfPage: 1, printedPage: null, text: 'one '.repeat(200) },
        { pdfPage: 2, printedPage: null, text: 'two '.repeat(200) },
      ],
      { size: 300 },
    );

    expect(chunks.map((chunk) => chunk.chunkIndex)).toEqual(
      chunks.map((_, index) => index),
    );
  });

  it('skips a page with no text rather than emitting an empty chunk', () => {
    const chunks = chunkPages([
      { pdfPage: 1, printedPage: null, text: '   \n  ' },
      { pdfPage: 2, printedPage: null, text: 'real content' },
    ]);

    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.pdfPage).toBe(2);
  });

  /** Chinese has no spaces, so the space-based boundary never matches. */
  it('still splits text with no spaces at all', () => {
    const chunks = chunkPages([{ pdfPage: 1, printedPage: null, text: '借'.repeat(900) }], {
      size: 300,
      overlap: 0,
    });

    expect(chunks.length).toBeGreaterThanOrEqual(3);
    expect(chunks.every((chunk) => chunk.content.length <= 300)).toBe(true);
  });

  it('terminates on text that offers no boundary near the end', () => {
    // A pathological input: one long run with a single space at the very start.
    const chunks = chunkPages([{ pdfPage: 1, printedPage: null, text: `a ${'b'.repeat(2000)}` }], {
      size: 250,
      overlap: 50,
    });

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.length).toBeLessThan(100);
  });
});

/** The acceptance criterion for M8: every transition is stated and tested. */
describe('the job state machine', () => {
  it('allows exactly the transitions it documents', () => {
    expect(allowedTransitions('queued')).toEqual(['running', 'cancelled']);
    expect(allowedTransitions('running')).toEqual([
      'succeeded',
      'failed',
      'cancelled',
      'queued',
    ]);
    expect(allowedTransitions('failed')).toEqual(['queued']);
    expect(allowedTransitions('succeeded')).toEqual([]);
    expect(allowedTransitions('cancelled')).toEqual([]);
  });

  it('refuses every transition it does not allow', () => {
    for (const from of JOB_STATUSES) {
      for (const to of JOB_STATUSES) {
        const expected = allowedTransitions(from).includes(to);
        expect(canTransition(from, to), `${from} -> ${to}`).toBe(expected);
      }
    }
  });

  it('treats success and cancellation as terminal', () => {
    // A cancel the system could undo on its own would not be a cancel, and a
    // succeeded job re-running would silently replace a result someone may
    // already have cited.
    for (const to of JOB_STATUSES) {
      expect(canTransition('succeeded', to)).toBe(false);
      expect(canTransition('cancelled', to)).toBe(false);
    }
  });

  it('lets a failed job be retried but not resurrected as running', () => {
    expect(canTransition('failed', 'queued')).toBe(true);
    expect(canTransition('failed', 'running')).toBe(false);
  });
});
