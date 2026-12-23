import type { Page } from '@playwright/test';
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
}
