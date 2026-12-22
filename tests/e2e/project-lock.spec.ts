import { expect, test, type Page } from '@playwright/test';

import { openProjectSection } from './helpers';

/**
 * The project password lock, end to end against a production build.
 *
 * Each test creates its own project: locking the seeded example project would
 * change what the other specs see, and a lock test that depends on another
 * test's state is one that passes for the wrong reason.
 *
 * Two tests, not six, and not run in parallel with each other. The local
 * driver is a single PGlite connection that serializes every query
 * (docs/KNOWN_ISSUES.md K11), so a test per assertion would spend the run
 * queueing and fail on the timeout rather than on the lock.
 */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const PASSWORD = 'a quiet afternoon in the archive';

async function createProject(page: Page, name: string) {
  await page.goto('/projects');
  await page.getByLabel('專案名稱').fill(name);
  await page.getByRole('button', { name: '建立專案' }).click();
  await page.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

async function openSecurity(page: Page) {
  await openProjectSection(page, '安全設定');
  await expect(page.getByRole('heading', { name: '專案安全設定' })).toBeVisible();
}

test.describe('project lock', () => {
  test('sets a password, locks, refuses the wrong one and accepts the right one', async ({
    page,
  }) => {
    const name = `E2E Lock ${Date.now()}`;
    await createProject(page, name);
    await openSecurity(page);

    // A project with no password says so rather than implying protection, and
    // the page does not claim the lock is encryption.
    await expect(page.getByText('未設定密碼', { exact: true })).toBeVisible();
    await expect(page.getByText(/並非靜態加密/)).toBeVisible();

    // Too short: the browser's own minLength stops it, and nothing is locked.
    // The server-side rule is covered in tests/integration/server-stack.test.ts.
    await page.getByLabel('新的專案密碼').fill('short');
    await page.getByLabel('再輸入一次新密碼').fill('short');
    await page.getByRole('button', { name: '設定密碼並鎖定' }).click();
    await expect(page.getByText('未設定密碼', { exact: true })).toBeVisible();

    await page.getByLabel('新的專案密碼').fill(PASSWORD);
    await page.getByLabel('再輸入一次新密碼').fill(PASSWORD);
    await page.getByRole('button', { name: '設定密碼並鎖定' }).click();

    // The form that reported success is replaced by the change and remove
    // forms, so the state card is what confirms it.
    await expect(page.getByText('已設定密碼', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: '變更專案密碼' })).toBeVisible();

    // Setting it leaves the owner holding an unlock, so lock it to see the
    // gate. The lock-now card is only shown while an unlock is held, so its
    // going away is the confirmation.
    await page.getByRole('button', { name: '立即鎖定' }).click();
    await expect(page.getByRole('button', { name: '立即鎖定' })).toHaveCount(0);

    await page.getByRole('link', { name: '回到專案' }).click();
    await expect(page.getByRole('heading', { name: '此專案已上鎖' })).toBeVisible();

    // The contents are not merely hidden by a style: there is no table at all.
    await expect(page.getByRole('table')).toHaveCount(0);

    await page.getByLabel('專案密碼').fill('definitely not it');
    await page.getByRole('button', { name: '解鎖專案' }).click();
    await expect(page.getByText('專案密碼不正確。')).toBeVisible();
    await expect(page.getByRole('heading', { name: '此專案已上鎖' })).toBeVisible();

    await page.getByLabel('專案密碼').fill(PASSWORD);
    await page.getByRole('button', { name: '解鎖專案' }).click();

    // Unlocked: the shell's tab strip is back. Since M5 it is only rendered
    // for an open project, because a tab's title names a case.
    await expect(page.getByRole('tab', { name: '專案總覽' })).toBeVisible();
  });

  test('keeps the unlock in an httpOnly cookie, and re-locks without it', async ({
    page,
    context,
  }) => {
    const name = `E2E Lock Cookie ${Date.now()}`;
    await createProject(page, name);
    const projectUrl = page.url();

    await openSecurity(page);
    await page.getByLabel('新的專案密碼').fill(PASSWORD);
    await page.getByLabel('再輸入一次新密碼').fill(PASSWORD);
    await page.getByRole('button', { name: '設定密碼並鎖定' }).click();
    await expect(page.getByText('已設定密碼', { exact: true })).toBeVisible();

    // Still open after a reload: the unlock is a cookie, not page state.
    await page.goto(projectUrl);
    await expect(page.getByRole('tab', { name: '專案總覽' })).toBeVisible();

    const unlockCookies = (await context.cookies()).filter((cookie) =>
      cookie.name.startsWith('ef_unlock_'),
    );
    expect(unlockCookies.length).toBeGreaterThan(0);
    // Script must not be able to read an unlock, and it must not ride along on
    // a cross-site navigation.
    expect(unlockCookies.every((cookie) => cookie.httpOnly)).toBe(true);
    expect(unlockCookies.every((cookie) => cookie.sameSite === 'Strict')).toBe(true);

    // The cookie is the credential: without it the project is shut, even
    // though the unlock session row is still live in the database.
    await context.clearCookies({ name: unlockCookies[0]!.name });
    await page.goto(projectUrl);
    await expect(page.getByRole('heading', { name: '此專案已上鎖' })).toBeVisible();
  });
});
