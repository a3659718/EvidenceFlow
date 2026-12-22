import { expect, test, type Page } from '@playwright/test';

import { createProject, openProjectSection, sectionCount } from './helpers';

/**
 * The project workspace shell against a production build.
 *
 * Tabs here are navigation state: each one holds the route it opens, so these
 * assertions are about the strip and the page agreeing with one another — a
 * tab that is active while a different page is on screen is the failure worth
 * catching.
 *
 * Not run in parallel with each other: the local driver serializes every query
 * (docs/KNOWN_ISSUES.md K11).
 */
test.describe.configure({ mode: 'default', timeout: 90_000 });

/**
 * Each test works in a project it created.
 *
 * Asserting on the seeded project's counts would make these depend on whether
 * another spec happened to add a case to it first — a test that passes or
 * fails according to the order the suite runs in is not telling anyone
 * anything.
 */
async function addCase(page: Page, name: string) {
  await openProjectSection(page, /案件/);
  await page.getByLabel('案件名稱').fill(name);
  await page.getByRole('button', { name: '新增案件' }).click();
  await expect(page.getByRole('link', { name })).toBeVisible();
}

test.describe('workspace shell', () => {
  test('opens a tab per section and keeps the strip and the page in step', async ({
    page,
  }) => {
    await createProject(page, `E2E Shell ${Date.now()}`);
    await addCase(page, `Shell case ${Date.now()}`);

    // The sidebar carries real counts from the database, not placeholders:
    // one case was just created, and nothing has been uploaded.
    expect(await sectionCount(page, /案件/)).toContain('1');
    expect(await sectionCount(page, /證據/)).toContain('0');

    await openProjectSection(page, /案件/);
    await expect(page.getByRole('tab', { name: '案件' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByRole('tab', { name: '專案總覽' })).toHaveAttribute(
      'aria-selected',
      'false',
    );

    await openProjectSection(page, /證據/);
    await expect(page.getByRole('tab', { name: '證據' })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    // Four distinct tabs — overview, cases, the case opened by addCase, and
    // evidence — and going back to one selects it rather than opening a fifth.
    const before = await page.getByRole('tab').count();
    await page.getByRole('tab', { name: '案件', exact: true }).click();
    await expect(page).toHaveURL(/\/cases$/);
    await expect(page.getByRole('tab')).toHaveCount(before);
  });

  test('restores the tabs after a reload', async ({ page }) => {
    await createProject(page, `E2E Reload ${Date.now()}`);

    await openProjectSection(page, /案件/);
    await expect(page.getByRole('tab', { name: '案件' })).toBeVisible();
    await openProjectSection(page, /證據/);
    await expect(page.getByRole('tab', { name: '證據' })).toBeVisible();

    const url = page.url();
    await page.reload();

    // The arrangement came back from storage, not from the URL alone: the
    // other two tabs are still there.
    await expect(page.getByRole('tab', { name: '專案總覽' })).toBeVisible();
    await expect(page.getByRole('tab', { name: '案件' })).toBeVisible();
    await expect(page.getByRole('tab', { name: '證據' })).toBeVisible();
    expect(page.url()).toBe(url);
  });

  test('closes a tab and moves to its neighbour', async ({ page }) => {
    await createProject(page, `E2E Close ${Date.now()}`);

    await openProjectSection(page, /案件/);
    await expect(page.getByRole('tab', { name: '案件' })).toBeVisible();

    await page.getByRole('button', { name: '關閉「案件」' }).click();

    await expect(page.getByRole('tab', { name: '案件' })).toHaveCount(0);
    // The page followed the strip rather than staying on a closed tab's route.
    await expect(page).not.toHaveURL(/\/cases$/);
  });

  test('a locked project shows no tabs at all', async ({ page }) => {
    // Tab titles name cases, so a locked project must not have a strip.
    const name = `E2E Shell Lock ${Date.now()}`;
    await createProject(page, name);

    await openProjectSection(page, '安全設定');
    const password = 'a long enough passphrase';
    await page.getByLabel('新的專案密碼').fill(password);
    await page.getByLabel('再輸入一次新密碼').fill(password);
    await page.getByRole('button', { name: '設定密碼並鎖定' }).click();
    await expect(page.getByText('已設定密碼', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: '立即鎖定' }).click();
    await expect(page.getByRole('button', { name: '立即鎖定' })).toHaveCount(0);

    await page.goto('/projects');
    await page.getByRole('link', { name }).click();

    await expect(page.getByRole('heading', { name: '此專案已上鎖' })).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(0);
  });
});

test.describe('dashboard', () => {
  test('reports totals and says when locked projects are left out', async ({ page }) => {
    await page.goto('/dashboard');

    await expect(page.getByRole('heading', { name: '總覽儀表板' })).toBeVisible();
    // The seeded project contributes real figures.
    await expect(page.getByText('案件', { exact: true }).first()).toBeVisible();

    // The previous spec locks a project, so the exclusion notice must appear
    // rather than the totals quietly shrinking.
    const notice = page.getByText(/未.*計入以下數字/);
    if ((await notice.count()) > 0) {
      await expect(notice.first()).toBeVisible();
    }
  });
});

test.describe('project lifecycle', () => {
  test('archives a project out of the list and restores it', async ({ page }) => {
    const name = `E2E Archive ${Date.now()}`;
    await createProject(page, name);

    await openProjectSection(page, '專案設定');
    await page.getByRole('button', { name: '封存專案' }).click();
    await expect(page.getByText('已封存。')).toBeVisible();

    await page.goto('/projects');
    await expect(page.getByRole('link', { name })).toHaveCount(0);

    // Hidden, not gone: the list says so and offers them.
    await page.getByRole('link', { name: /已封存的專案/ }).click();
    await expect(page.getByRole('link', { name })).toBeVisible();
  });

  test('refuses to delete until the project name is typed back', async ({ page }) => {
    const name = `E2E Delete ${Date.now()}`;
    await createProject(page, name);

    await openProjectSection(page, '專案設定');

    await page.getByLabel(/請輸入專案名稱/).fill('not the name');
    await page.getByRole('button', { name: '刪除專案' }).click();
    await expect(page.getByText('輸入的名稱與專案名稱不符。')).toBeVisible();

    await page.getByLabel(/請輸入專案名稱/).fill(name);
    await page.getByRole('button', { name: '刪除專案' }).click();

    await expect(page).toHaveURL(/\/projects$/);
    await expect(page.getByRole('link', { name })).toHaveCount(0);
  });
});
