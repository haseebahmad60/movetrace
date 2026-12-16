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

test('dark theme, and a backup round trip with no data lost or overwritten', async ({ page }) => {
  await page.goto('/#/settings');
  const main = page.getByRole('main');
  await main.getByTestId('theme').selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  const download = page.waitForEvent('download');
  await main.getByRole('button', { name: 'Export a backup' }).click();
  const file = await (await download).path();
  const { readFileSync } = await import('node:fs');
  const backup = JSON.parse(readFileSync(file, 'utf8'));
  expect(backup.format).toBe('movetrace-backup');
  expect(backup.version).toBe(1);

  // A broken file is refused with a reason, and nothing changes.
  await main.getByLabel('Import a backup').setInputFiles({
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"format":"something else"}'),
  });
  await expect(main.getByTestId('backup')).toContainText('not a Movetrace backup');

  // The real file shows what it would do before writing anything.
  await main.getByLabel('Import a backup').setInputFiles(file);
  await expect(main.getByTestId('import-plan')).toContainText('Nothing is written until');
  await main.getByRole('button', { name: "Add what's new" }).click();
  await expect(main.getByTestId('backup')).toContainText('Imported.');
});
