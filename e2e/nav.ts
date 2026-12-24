import { expect, type Page } from '@playwright/test';
import { GROUPS } from '../apps/web/src/nav';

/** Opens a page from the menu, by its name there. Its group first, if that one is folded. */
export async function openPage(page: Page, name: string) {
  const nav = page.getByRole('navigation', { name: 'Pages' });
  const menu = page.getByRole('button', { name: 'Menu' });
  if (await menu.isVisible()) await menu.click();
  // A name can have the number of waiting puzzles behind it.
  const button = (label: string) =>
    nav.getByRole('button', { name: new RegExp(`^${label} ?\\d*$`) });
  const group = GROUPS.find((g) => g.pages.some((p) => p.label === name))!;
  if (!(await button(name).isVisible())) await button(group.label).click();
  await button(name).click();
  // The menu changes a moment after the click. Until then it still shows the pages of the old
  // group, and the next call would look for its page there. On a phone the menu has folded
  // again by then, so it is found by its id: a role only finds what is visible.
  await expect(page.locator('#site-nav [aria-current="page"]')).toHaveText(
    new RegExp(`^${name}\\s*\\d*$`),
  );
}
