import { expect, test } from '@playwright/test';

test.describe('theme switching', () => {
  test('applies the chosen theme and keeps it after a reload', async ({ page }) => {
    await page.goto('/');

    const html = page.locator('html');
    // next-themes resolves "system" to a concrete class on mount.
    await expect(html).toHaveClass(/light|dark/);

    await page.getByTestId('theme-toggle').click();
    await page.getByTestId('theme-option-dark').click();
    await expect(html).toHaveClass(/dark/);

    await page.reload();
    await expect(html).toHaveClass(/dark/);

    await page.getByTestId('theme-toggle').click();
    await page.getByTestId('theme-option-light').click();
    await expect(html).toHaveClass(/light/);
    await expect(html).not.toHaveClass(/dark/);

    await page.reload();
    await expect(html).toHaveClass(/light/);
  });

  test('stores the preference under a namespaced key', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('theme-toggle').click();
    await page.getByTestId('theme-option-dark').click();
    await expect(page.locator('html')).toHaveClass(/dark/);

    const stored = await page.evaluate(() => localStorage.getItem('ef-theme'));
    expect(stored).toBe('dark');
  });
});
