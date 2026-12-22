import { requireUnlocked } from '@/server/guards';
import { errorResponse } from '@/server/http';
import { getProjectEvidenceView } from '@/server/services/projects';

/**
 * The evidence manifest, as CSV.
 *
 * A list of what is in the project, for taking somewhere else — a filing, a
 * colleague, a spreadsheet. It carries metadata only: no file contents, and
 * never the storage key.
 */
export const dynamic = 'force-dynamic';

/**
 * Quotes a value for CSV.
 *
 * The leading apostrophe on anything starting with `=`, `+`, `-` or `@` is not
 * decoration: spreadsheets treat those as formulas, so an evidence title of
 * `=HYPERLINK(...)` would execute when the file is opened. This is CSV
 * injection, and the manifest is exactly the sort of file that gets opened in
 * Excel without a thought (docs/SECURITY.md T10).
 */
function csvCell(value: string | number | null): string {
  if (value === null) return '';

  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;

  return `"${text.replaceAll('"', '""')}"`;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  try {
    const { projectId } = await params;
    await requireUnlocked(projectId);

    const view = await getProjectEvidenceView(projectId);

    const header = [
      'evidence_number',
      'title',
      'document_date',
      'date_precision',
      'verification_status',
      'processing_status',
      'file_type',
      'file_size_bytes',
      'linked_cases',
      'has_file',
    ];

    const rows = view.items.map((item) =>
      [
        csvCell(item.evidenceNumber),
        csvCell(item.title),
        // The recorded precision travels with the date, so a reader of the CSV
        // cannot mistake a year-only date for a known day.
        csvCell(item.documentDate),
        csvCell(item.documentDatePrecision),
        csvCell(item.verificationStatus),
        csvCell(item.processingStatus),
        csvCell(item.fileType),
        csvCell(item.fileSize),
        csvCell(item.caseCount),
        csvCell(item.hasFile ? 'yes' : 'no'),
      ].join(','),
    );

    // The BOM is what makes Excel read it as UTF-8 rather than the system
    // codepage, which otherwise mangles every Chinese title.
    const body = `\uFEFF${header.map(csvCell).join(',')}\n${rows.join('\n')}\n`;

    return new Response(body, {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="evidence-${projectId}.csv"`,
        'cache-control': 'no-store, private',
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
