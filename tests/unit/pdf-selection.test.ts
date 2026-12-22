import { describe, expect, it } from 'vitest';

import { citationLabel } from '@/shared/types/annotation';

/**
 * Citation labels are built from the record's own fields, never from model
 * output, and they show both page numbers when those differ — "page 12" means
 * two different things to the person holding the paper and the person
 * scrolling the file (docs/PRD.md §4.3).
 */
describe('citation labels', () => {
  it('names the evidence and the PDF page', () => {
    expect(citationLabel({ evidenceNumber: 'E-001', pdfPage: 12 })).toBe('[E-001, PDF p.12]');
  });

  it('shows the printed page as well when there is one', () => {
    expect(
      citationLabel({ evidenceNumber: 'E-001', pdfPage: 12, printedPage: '8' }),
    ).toBe('[E-001, PDF p.12, 印刷頁 8]');
  });

  it('keeps a printed page that is not a number', () => {
    // Documents number themselves in every imaginable way; forcing an integer
    // would quietly discard "ii" or "A-3".
    expect(
      citationLabel({ evidenceNumber: '聲證一', pdfPage: 3, printedPage: 'A-3' }),
    ).toBe('[聲證一, PDF p.3, 印刷頁 A-3]');
  });

  it('omits the page when the source has none', () => {
    expect(citationLabel({ evidenceNumber: 'E-002', pdfPage: null })).toBe('[E-002]');
  });
});
