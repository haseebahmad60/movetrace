import { expect, type Page } from '@playwright/test';
import { MORE_PAGES } from '../apps/web/src/ui/nav';

/** Opens a page from the menu, by its name there. Under "More", if it is one of those. */
export async function openPage(page: Page, name: string) {
  const nav = page.getByRole('navigation', { name: 'Pages' });
  if (MORE_PAGES.some((p) => p.label === name)) {
    const more = nav.getByRole('button', { name: 'More' });
    await more.click();
    await nav.getByRole('link', { name: new RegExp(`^${name}`) }).click();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
  } else {
    // The puzzles can say how many reviews are due.
    await nav.getByRole('link', { name: new RegExp(`^${name}( ?\\d+ reviews due)?$`) }).click();
  }
  await expect(nav.locator('[aria-current="page"]')).toHaveText(new RegExp(`^${name}`));
}
