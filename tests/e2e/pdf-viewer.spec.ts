import { expect, test, type Page } from '@playwright/test';

import { createProject, openProjectSection } from './helpers';

/**
 * The document viewer against a production build.
 *
 * A minimal but genuinely valid PDF, written by hand: one page, one text
 * object, correct xref offsets. Shipping a .pdf fixture would be committing a
 * binary document to the repository, which is the one thing this project's
 * .gitignore exists to stop.
 */
test.describe.configure({ mode: 'default', timeout: 120_000 });

function onePagePdf(text: string): Buffer {
  const header = '%PDF-1.4\n';
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
      '/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  const stream = `BT /F1 24 Tf 72 700 Td (${text}) Tj ET`;
  objects.push(`5 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`);

  let body = '';
  const offsets: number[] = [];
  for (const object of objects) {
    offsets.push(header.length + body.length);
    body += object;
  }

  const xrefStart = header.length + body.length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    xref += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }

  const trailer =
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return Buffer.from(header + body + xref + trailer, 'latin1');
}

async function uploadAndOpen(page: Page, name: string, text: string) {
  await openProjectSection(page, /證據/);
  await page.locator('input[type="file"]').setInputFiles([
    { name, mimeType: 'application/pdf', buffer: onePagePdf(text) },
  ]);
  await expect(page.getByRole('list', { name: '本次上傳的檔案' }).getByText(/^E-\d{3}$/)).toBeVisible();

  const title = name.replace(/\.pdf$/, '');
  await page.getByRole('table').getByRole('link', { name: title }).click();
}

test.describe('document viewer', () => {
  test('renders the PDF and reports its page count', async ({ page }) => {
    await createProject(page, `E2E Viewer ${Date.now()}`);
    await uploadAndOpen(page, 'statement.pdf', 'Evidence Flow test page');

    // The canvas is the rendered page; the page control reports the total.
    await expect(page.getByTestId('pdf-page').locator('canvas')).toBeVisible();
    await expect(page.getByText('/ 1')).toBeVisible();

    // The SHA-256 is shown with what it means, never on its own.
    await expect(page.getByText(/^SHA-256 [0-9a-f]{64}$/)).toBeVisible();
  });

  /**
   * The text layer is what makes a highlight come from a real selection rather
   * than from dragging a box. If PDF.js did not place it, there is nothing to
   * select and the whole feature is a picture of text.
   */
  test('places a selectable text layer over the page', async ({ page }) => {
    await createProject(page, `E2E Text layer ${Date.now()}`);
    await uploadAndOpen(page, 'selectable.pdf', 'Selectable evidence text');

    const layer = page.getByTestId('pdf-page').locator('.textLayer');
    await expect(layer).toBeAttached();
    await expect(layer.locator('span').first()).toBeAttached();
    await expect(layer).toContainText('Selectable evidence text');
  });

  test('says so instead of showing an empty frame for a type it cannot render', async ({
    page,
  }) => {
    await createProject(page, `E2E No viewer ${Date.now()}`);
    await openProjectSection(page, /證據/);
    await page.locator('input[type="file"]').setInputFiles([
      { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('plain notes\n') },
    ]);
    await expect(page.getByRole('list', { name: '本次上傳的檔案' }).getByText(/^E-\d{3}$/)).toBeVisible();

    await page.getByRole('table').getByRole('link', { name: 'notes' }).click();
    await expect(page.getByText(/沒有內建檢視器/)).toBeVisible();
    await expect(page.getByRole('link', { name: '下載' })).toBeVisible();
  });

  test('offers the highlight panel, and says how to start one', async ({ page }) => {
    await createProject(page, `E2E Panel ${Date.now()}`);
    await uploadAndOpen(page, 'panel.pdf', 'Highlightable text');

    await expect(page.getByRole('region', { name: '新增高亮' })).toBeVisible();
    await expect(page.getByText('在文件上選取文字即可建立高亮。')).toBeVisible();
    await expect(page.getByRole('region', { name: '高亮', exact: true })).toContainText('尚未有高亮');
    await expect(page.getByRole('region', { name: '引用' })).toContainText('尚未建立引用');
  });
});

test.describe('document processing', () => {
  test('extracts the text after upload and reports it in the queue', async ({ page }) => {
    await createProject(page, `E2E Ingest ${Date.now()}`);
    await uploadAndOpen(page, 'ingest.pdf', 'Searchable evidence body');

    // Back to the list, where the queue panel lives.
    await openProjectSection(page, /證據/);

    // The upload runs the queue once, so the record should already be done.
    await expect(page.getByRole('table')).toContainText('已完成');
    await expect(page.getByText(/佇列中 0 件/)).toBeVisible();

    // And the panel is honest about why a button exists at all.
    await expect(page.getByText(/目前沒有背景工作程序/)).toBeVisible();
  });

  test('exports the evidence manifest as CSV', async ({ page }) => {
    await createProject(page, `E2E Manifest ${Date.now()}`);
    await uploadAndOpen(page, 'manifest.pdf', 'Manifest row');
    await openProjectSection(page, /證據/);

    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: '匯出 CSV 清冊' }).click();
    const file = await download;

    expect(file.suggestedFilename()).toMatch(/^evidence-.*\.csv$/);
  });
});
