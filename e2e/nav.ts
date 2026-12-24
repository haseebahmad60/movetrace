import { expect, type Page } from '@playwright/test';
import { GROUPS } from '../apps/web/src/nav';

/** Opens a page from the menu, by its name there. Its group first, if that is another one. */
export async function openPage(page: Page, name: string) {
  const nav = page.getByRole('navigation', { name: 'Pages' });
  // The group with the puzzles can say how many reviews are due.
  const link = (label: string) =>
    nav.getByRole('link', { name: new RegExp(`^${label}( ?\\d+ reviews due)?$`) });
  const group = GROUPS.find((g) => g.pages.some((p) => p.label === name))!;
  if (!(await link(name).isVisible())) await link(group.label).click();
  await link(name).click();
  // The menu changes a moment after the click. Until then it still shows the pages of the old
  // group, and the next call would look for its page there.
  await expect(nav.locator('[aria-current="page"]')).toHaveText(new RegExp(`^${name}`));
}
