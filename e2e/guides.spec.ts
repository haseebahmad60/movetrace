import { expect, test } from '@playwright/test';

// The pages for people who come from a search engine (D-490).
test('a new visitor can read about the puzzles and come back to the app', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await page.goto('/');
  await page.getByRole('link', { name: 'How the puzzles work' }).click();
  await expect(page).toHaveURL(/\/chess-puzzles-from-your-games$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Chess puzzles from your own games',
  );
  // The picture and the font are there, and the security policy blocks nothing.
  const picture = page.getByRole('img', { name: /A chess puzzle/ });
  await expect.poll(() => picture.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1400);
  // On the live site the font can come a moment after the page.
  await expect
    .poll(() => page.evaluate(() => document.fonts.check('16px "Archivo Variable"')))
    .toBe(true);
  await page.getByRole('link', { name: 'Open Movetrace' }).click();
  await expect(page.getByRole('button', { name: 'Import games' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('without JavaScript the home page still says what it is', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Movetrace');
  await page.getByRole('link', { name: 'Find the chess mistakes you repeat' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Find the chess mistakes you repeat',
  );
  await context.close();
});
