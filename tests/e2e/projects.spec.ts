import { expect, test, type Page } from '@playwright/test';

import { openProjectSection } from './helpers';

/**
 * The project → case → evidence flow against a production build.
 *
 * The server runs the local data driver with its own database (see
 * playwright.config.ts), so these assertions go through the real migrations,
 * the real RLS policies and the real queries — not a mocked API.
 */

test.describe('projects', () => {
  test('lists the seeded example project with counts from the database', async ({ page }) => {
    await page.goto('/projects');

    const card = page.getByRole('listitem').filter({ hasText: '東海貿易' });
    await expect(card).toBeVisible();

    // Counts come from the data, so the example project must show its two
    // cases and three evidence records rather than placeholder zeros.
    await expect(card).toContainText('2');
    await expect(card).toContainText('3');
  });

  test('says plainly that the identity is a local stand-in', async ({ page }) => {
    await page.goto('/projects');

    await expect(page.getByText('本機開發身分')).toBeVisible();
    await expect(page.getByText('e2e@evidenceflow.test')).toBeVisible();
  });

  test('creates a project and shows it in the list', async ({ page }) => {
    const name = `E2E Project ${Date.now()}`;

    await page.goto('/projects');
    await page.getByLabel('專案名稱').fill(name);
    await page.getByRole('button', { name: '建立專案' }).click();

    await expect(page.getByRole('link', { name })).toBeVisible();
    // The form is cleared, so the next project does not inherit this one.
    await expect(page.getByLabel('專案名稱')).toHaveValue('');
  });

  test('rejects an empty project name without creating anything', async ({ page }) => {
    await page.goto('/projects');

    const before = await page.getByRole('listitem').count();
    await page.getByRole('button', { name: '建立專案' }).click();

    // The browser's own required-field check stops the submit.
    await expect(page.getByLabel('專案名稱')).toBeFocused();
    expect(await page.getByRole('listitem').count()).toBe(before);
  });
});

test.describe('project detail', () => {
  /**
   * Since M5 the evidence table and the case form are routes of their own
   * inside the project shell, reached from the sidebar, rather than sections
   * of the overview page.
   */
  async function openSection(page: Page, label: string | RegExp) {
    await page.goto('/projects');
    await page.getByRole('link', { name: /東海貿易/ }).click();
    await openProjectSection(page, label);
  }

  test('shows evidence with the precision each date was recorded at', async ({ page }) => {
    await openSection(page, /證據/);

    const table = page.getByRole('table');
    await expect(table).toBeVisible();

    // E-001 is dated to the day; E-003 is known only to the year and must not
    // be padded to 2023-01-01.
    await expect(table.getByRole('row', { name: /E-001/ })).toContainText('2023-05-12');

    const yearOnly = table.getByRole('row', { name: /E-003/ });
    await expect(yearOnly).toContainText('2023');
    await expect(yearOnly).not.toContainText('2023-');
  });

  test('marks evidence that has no file yet', async ({ page }) => {
    await openSection(page, /證據/);

    // Nothing has been uploaded before M6, and the rows say so rather than
    // looking like openable documents.
    await expect(page.getByText('尚未有檔案').first()).toBeVisible();
  });

  test('creates a case and opens its detail page', async ({ page }) => {
    const name = `E2E Case ${Date.now()}`;

    await openSection(page, /案件/);

    await page.getByLabel('案件名稱').fill(name);
    await page.getByLabel('管轄／地區').fill('Singapore');
    await page.getByRole('button', { name: '新增案件' }).click();

    await page.getByRole('link', { name }).click();

    await expect(page.getByRole('heading', { name })).toBeVisible();
    // Jurisdiction is free text: the product is not tied to one legal system.
    await expect(page.getByText('Singapore')).toBeVisible();
    await expect(page.getByText('尚未有證據關聯到此案件')).toBeVisible();
  });
});

test.describe('access control', () => {
  test('returns not found for a project id that does not exist', async ({ page }) => {
    const response = await page.goto('/projects/00000000-0000-0000-0000-000000000000');

    expect(response?.status()).toBe(404);
  });

  test('returns not found for a malformed project id', async ({ page }) => {
    const response = await page.goto('/projects/not-a-uuid');

    // A bad id must not surface a database error to the caller.
    expect(response?.status()).toBe(404);
  });
});
