import { expect, test } from '@playwright/test';

// Quick checks that need no games: every page opens, and the support link is there.
test('every page opens with an empty database', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation');
  const main = page.getByRole('main');
  for (const name of [
    'Overview',
    'Import',
    'Games',
    'Mistakes',
    'Puzzles',
    'Deja vu',
    'Openings',
    'Progress',
    'Settings',
  ]) {
    await nav.getByRole('button', { name }).click();
    await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
  }
  await nav.getByRole('button', { name: 'Puzzles' }).click();
  await expect(main.getByText('No puzzles due right now.')).toBeVisible();
});

test('the Buy me a coffee link is in the footer and on the Settings page', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('contentinfo').getByRole('link', { name: /coffee/i })).toBeVisible();
  await page.getByRole('navigation').getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('main').getByRole('link', { name: /coffee/i })).toBeVisible();
});

test('a wrong password is refused', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation').getByRole('button', { name: 'Settings' }).click();
  const main = page.getByRole('main');
  await main.getByLabel('Email').fill('nobody@example.com');
  await main.getByLabel(/^Password/).fill('not the right one');
  await main.getByRole('button', { name: 'Log in' }).click();
  await expect(main.getByRole('status')).toHaveText(/wrong email or password/i);
});
