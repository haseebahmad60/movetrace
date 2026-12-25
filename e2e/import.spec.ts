import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fakeChessCom } from './chesscom';

const month = JSON.parse(
  readFileSync(
    new URL('../packages/core/test/fixtures/chesscom-month.json', import.meta.url),
    'utf8',
  ),
) as { games: { url: string; end_time: number }[] };

// Import everything with one tick, come back later, and add only the new games.
test('import all games, then only the newest, then by itself', async ({ page }) => {
  let played = month.games.slice(0, 2);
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
  const today = Math.max(...month.games.map((g) => g.end_time)) * 1000 + 60_000;
  await page.clock.setFixedTime(today);
  await page.goto('/#/import');
  const main = page.getByRole('main');
  await main.getByPlaceholder('username').fill('haseebatchess');
  await main.getByRole('button', { name: 'Import all games' }).click();
  await expect(main.getByRole('status')).toHaveText('Done. 2 new games from haseebatchess.');
  // The moves that repeat are checked right away, before any game is analyzed (D-520).
  await expect(main.getByTestId('import-next')).toContainText('are checked in all your games', {
    timeout: 60_000,
  });

  // The username is still there after a reload.
  await page.reload();
  await expect(main.getByPlaceholder('username')).toHaveValue('haseebatchess');
  await expect(main.getByTestId('accounts')).toContainText('2 games');

  // A game later: one click on the Games page adds it.
  played = month.games.slice(0, 3);
  await page.goto('/#/games');
  await main.getByRole('button', { name: 'Import newest games' }).click();
  await expect(main.getByTestId('import-newest')).toContainText('Done. 1 new game from');
  await expect(main.getByText('3 games are waiting for analysis.')).toBeVisible();
  await main.getByRole('button', { name: 'Import newest games' }).click();
  await expect(main.getByTestId('import-newest')).toContainText('No new games.');

  // Two hours and one game later: with the choice on Settings, opening the app adds it (D-346).
  played = month.games;
  await page.goto('/#/settings');
  await main.getByLabel('When I open Movetrace').selectOption('Get my new games');
  await page.clock.setFixedTime(today + 2 * 3_600_000);
  await page.reload();
  await expect(main.getByTestId('account-haseebatchess')).toContainText('4 games');
  await page.goto('/#/games');
  await expect(main.getByText('4 games are waiting for analysis.')).toBeVisible();

  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/games.png` });
    await page.goto('/#/import');
    await expect(main.getByTestId('accounts')).toBeVisible();
    await page.screenshot({ path: `${process.env.SHOTS}/import.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${process.env.SHOTS}/import-phone.png`, fullPage: true });
  }
});

// Only rapid was imported first. The newest games still come in every time control (D-400).
test('the newest games are not only rapid', async ({ page }) => {
  await fakeChessCom(page);
  const today = Math.max(...month.games.map((g) => g.end_time)) * 1000 + 60_000;
  await page.clock.setFixedTime(today);
  await page.goto('/#/import');
  const main = page.getByRole('main');
  await main.getByPlaceholder('username').fill('haseebatchess');
  await main.getByText('Only some time controls or dates').click();
  for (const name of ['bullet', 'blitz', 'daily']) await main.getByLabel(name).uncheck();
  await main.getByRole('button', { name: 'Import these games' }).click();
  await expect(main.getByRole('status')).toHaveText('Done. 1 new game from haseebatchess.');

  await main.getByRole('button', { name: 'Import newest games' }).click();
  await expect(main.getByRole('status')).toHaveText('Done. 3 new games from haseebatchess.');
  await expect(main.getByTestId('accounts')).toContainText('4 games');
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/import-fixed.png`, fullPage: true });
});
