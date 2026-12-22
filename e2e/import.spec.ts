import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const month = JSON.parse(
  readFileSync(
    new URL('../packages/core/test/fixtures/chesscom-month.json', import.meta.url),
    'utf8',
  ),
) as { games: { url: string; end_time: number }[] };

// Import everything with one tick, come back later, and add only the new games.
test('import all games, then only the newest', async ({ page }) => {
  let played = month.games.slice(0, 3);
  await page.route('https://api.chess.com/**', (route) => {
    const url = route.request().url();
    return route.fulfill({
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: url.endsWith('/games/archives')
        ? JSON.stringify({ archives: [url.replace('/archives', '/2026/11')] })
        : JSON.stringify({ games: played }),
    });
  });
  // The saved games are from November, so "today" is just after the last one.
  await page.clock.setFixedTime(Math.max(...month.games.map((g) => g.end_time)) * 1000 + 60_000);
  await page.goto('/#/import');
  const main = page.getByRole('main');
  await main.getByPlaceholder('username').fill('haseebatchess');
  await main.getByLabel(/Import all my games/).check();
  await expect(main.getByLabel('rapid', { exact: true })).toBeDisabled();
  await main.getByRole('button', { name: 'Import all games' }).click();
  await expect(main.getByRole('status')).toHaveText('Done. 3 new games from haseebatchess.');

  // The username is still there after a reload.
  await page.reload();
  await expect(main.getByPlaceholder('username')).toHaveValue('haseebatchess');
  await expect(main.getByTestId('accounts')).toContainText('3 games');

  // A game later: one click on the Games page adds it.
  played = month.games;
  await page.goto('/#/games');
  await main.getByRole('button', { name: 'Import newest games' }).click();
  await expect(main.getByTestId('import-newest')).toContainText('Done. 1 new game from');
  await expect(main.getByText('4 games are waiting for analysis.')).toBeVisible();
  await main.getByRole('button', { name: 'Import newest games' }).click();
  await expect(main.getByTestId('import-newest')).toContainText('No new games.');

  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/games.png` });
    await page.goto('/#/import');
    await expect(main.getByTestId('accounts')).toBeVisible();
    await page.screenshot({ path: `${process.env.SHOTS}/import.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${process.env.SHOTS}/import-phone.png`, fullPage: true });
  }
});
