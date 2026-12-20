import { expect, test } from '@playwright/test';

const ZH_HEADING = 'AI 調查與證據情報工作平台';
const EN_HEADING = 'AI Investigation & Evidence Intelligence Platform';

test.describe('locale switching', () => {
  test('defaults to Traditional Chinese', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hant');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(ZH_HEADING);
  });

  test('switches to English and keeps it after a reload', async ({ page }) => {
    await page.goto('/');

    await page.getByTestId('locale-switcher').click();
    await page.getByTestId('locale-option-en').click();

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(EN_HEADING);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');

    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(EN_HEADING);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });

  test('switches back to Traditional Chinese', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('locale-switcher').click();
    await page.getByTestId('locale-option-en').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(EN_HEADING);

    await page.getByTestId('locale-switcher').click();
    await page.getByTestId('locale-option-zh-Hant').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(ZH_HEADING);
  });

  test('renders no raw message keys', async ({ page }) => {
    await page.goto('/');
    // A missing translation renders as its dotted key path.
    await expect(page.locator('body')).not.toContainText(/\b(home|app|legal)\.\w+/);
  });
});
