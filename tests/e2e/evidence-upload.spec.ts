import { expect, test, type Page } from '@playwright/test';

import { createProject, openProjectSection } from './helpers';

/**
 * Uploading evidence, end to end against a production build.
 *
 * Each test uses a project of its own, so a file left behind by one cannot
 * decide whether another sees a duplicate.
 */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const PDF = Buffer.from('%PDF-1.7\nE2E upload fixture\n%%EOF\n', 'utf8');

/** The uploader's own list, so an assertion cannot drift into the table. */
function queue(page: Page) {
  return page.getByRole('list', { name: '本次上傳的檔案' });
}

async function uploadFiles(
  page: Page,
  files: { name: string; mimeType: string; buffer: Buffer }[],
) {
  await page.locator('input[type="file"]').setInputFiles(files);
}

test.describe('evidence upload', () => {
  test('stores a file, numbers it, and offers it for download', async ({ page }) => {
    await createProject(page, `E2E Upload ${Date.now()}`);
    await openProjectSection(page, /證據/);

    await uploadFiles(page, [
      { name: 'contract.pdf', mimeType: 'application/pdf', buffer: PDF },
    ]);

    // The per-file row reports the number it was given, not just "done".
    await expect(queue(page).getByText(/^E-\d{3}$/)).toBeVisible();

    const table = page.getByRole('table');
    await expect(table.getByRole('row', { name: /contract/ })).toBeVisible();
    // A stored file is downloadable; the link carries the evidence id, never
    // the storage key.
    const download = table.getByRole('link', { name: '下載' });
    await expect(download).toBeVisible();
    await expect(download).toHaveAttribute('href', /^\/api\/evidence\/[0-9a-f-]{36}\/file$/);
  });

  test('says when the same bytes are already filed, instead of storing them twice', async ({
    page,
  }) => {
    await createProject(page, `E2E Dup ${Date.now()}`);
    await openProjectSection(page, /證據/);

    await uploadFiles(page, [{ name: 'a.pdf', mimeType: 'application/pdf', buffer: PDF }]);
    await expect(queue(page).getByText(/^E-\d{3}$/)).toBeVisible();

    await uploadFiles(page, [
      { name: 'a-renamed.pdf', mimeType: 'application/pdf', buffer: PDF },
    ]);

    await expect(queue(page).getByText(/內容與 E-\d{3} 相同/)).toBeVisible();
    // One row, not two: renaming a file does not make it a second exhibit.
    await expect(page.getByRole('table').getByRole('row')).toHaveCount(2);
  });

  /**
   * The browser's mime type says application/pdf and the name ends in .pdf.
   * Only the bytes disagree, and only the server looks at those.
   */
  test('refuses a file that is not what its name claims', async ({ page }) => {
    await createProject(page, `E2E Disguise ${Date.now()}`);
    await openProjectSection(page, /證據/);

    await uploadFiles(page, [
      {
        name: 'invoice.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]),
      },
    ]);

    await expect(queue(page).getByText('不支援這種檔案類型。')).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
  });

  test('uploads a batch and reports each file separately', async ({ page }) => {
    await createProject(page, `E2E Batch ${Date.now()}`);
    await openProjectSection(page, /證據/);

    await uploadFiles(page, [
      { name: 'one.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\none\n') },
      { name: 'two.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\ntwo\n') },
      { name: 'bad.exe', mimeType: 'application/octet-stream', buffer: Buffer.from([0x4d, 0x5a]) },
    ]);

    // Two stored, one refused — and the refusal does not take the batch with it.
    await expect(queue(page).getByText(/^E-\d{3}$/)).toHaveCount(2);
    await expect(page.getByRole('button', { name: '重試' })).toBeVisible();
    await expect(page.getByRole('table').getByRole('row')).toHaveCount(3);
  });

  test('states plainly what the hash does and does not prove', async ({ page }) => {
    await createProject(page, `E2E Hash notice ${Date.now()}`);
    await openProjectSection(page, /證據/);

    await expect(page.getByText(/不證明文件內容真實或具法律證據能力/)).toBeVisible();
  });
});
