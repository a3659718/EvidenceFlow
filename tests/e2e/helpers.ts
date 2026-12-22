import { expect, type Page } from '@playwright/test';

/**
 * Opens a section of the project shell.
 *
 * The sidebar is a column on a wide screen and a drawer on a phone, so a spec
 * that only knew about one of them would pass on desktop and time out on
 * mobile waiting for a hidden link — which is exactly how the drawer went
 * unexercised until now.
 */
export async function openProjectSection(page: Page, label: string | RegExp) {
  const link = await sidebarLink(page, label);
  await link.click();
}

/**
 * The sidebar's link for a section.
 *
 * Which of the two sidebars to use is decided from the viewport width, not
 * from `isVisible()`: that is a point-in-time check with no auto-wait, so a
 * call made while the shell is still rendering falls through to the wrong
 * branch and then waits for an element that will never appear.
 *
 * 1024px is Tailwind's `lg`, where project-sidebar.tsx swaps the column for
 * the drawer.
 */
async function sidebarLink(page: Page, label: string | RegExp) {
  const wide = (page.viewportSize()?.width ?? 1280) >= 1024;

  if (wide) {
    return page.getByRole('navigation', { name: '專案導覽' }).getByRole('link', { name: label });
  }

  await page.getByRole('button', { name: '專案導覽' }).click();
  const drawer = page.getByRole('dialog', { name: '專案導覽' });
  await expect(drawer).toBeVisible();
  return drawer.getByRole('link', { name: label });
}

/** The sidebar's own count for a section, whichever form the sidebar takes. */
export async function sectionCount(page: Page, label: string | RegExp): Promise<string> {
  const link = await sidebarLink(page, label);
  const text = (await link.innerText()).trim();

  // Leave the drawer as it was found, so the next action is not aimed at a
  // link hidden behind a modal.
  if ((page.viewportSize()?.width ?? 1280) < 1024) await page.keyboard.press('Escape');

  return text;
}

/** Creates a project from the list page and opens it. */
export async function createProject(page: Page, name: string) {
  await page.goto('/projects');
  await page.getByLabel('專案名稱').fill(name);
  await page.getByRole('button', { name: '建立專案' }).click();
  await page.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

/**
 * The open-tabs strip.
 *
 * Its entries are links in a navigation landmark, not ARIA tabs: they navigate
 * to routes and own no tabpanel, so calling them tabs would describe a
 * relationship to a screen reader that does not exist.
 */
export function tabStrip(page: Page) {
  return page.getByRole('navigation', { name: '開啟的分頁' });
}

export function tab(page: Page, name: string | RegExp) {
  return tabStrip(page).getByRole('link', { name });
}
