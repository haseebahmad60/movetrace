import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openPage } from './nav';

interface ApiGame {
  url: string;
  uuid?: string;
  white: { username: string };
  black: { username: string };
}
const month = JSON.parse(
  readFileSync(
    new URL('../packages/core/test/fixtures/chesscom-month.json', import.meta.url),
    'utf8',
  ),
) as { games: ApiGame[] };

/** The same player's second account: one of the games, under another name and number. */
const second = month.games.slice(0, 1).map((g) => {
  const renamed = JSON.stringify(g).replaceAll(/haseebatchess/gi, 'haseebis');
  return { ...(JSON.parse(renamed) as ApiGame), url: 'https://www.chess.com/game/live/990001' };
});

async function twoPlayers(page: Page) {
  await page.route('https://api.chess.com/**', (route) => {
    const url = route.request().url();
    const games = url.includes('/haseebis/') ? second : month.games;
    return route.fulfill({
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: url.endsWith('/games/archives')
        ? JSON.stringify({ archives: [url.replace('/archives', '/2026/11')] })
        : JSON.stringify({ games }),
    });
  });
}

// Two Chess.com accounts of one player: their games, stats and puzzles never mix (D-360).
test('each account keeps its own games and stats', async ({ page }) => {
  await twoPlayers(page);
  await page.goto('/#/import');
  const main = page.getByRole('main');
  const picker = page.getByTestId('account-picker');
  const importAll = async (name: string) => {
    await main.getByPlaceholder('username').fill(name);
    await main.getByLabel(/Import all my games/).check();
    await main.getByRole('button', { name: 'Import all games' }).last().click();
    await expect(main.getByRole('status')).toContainText(`from ${name}.`);
  };

  await importAll('haseebatchess');
  await expect(picker).toHaveCount(0);
  await importAll('haseebis');

  // The new account is the one that shows, and the result of the import stays.
  await expect(picker).toHaveValue('haseebis');
  await expect(main.getByTestId('shown-account')).toContainText('You are looking at haseebis.');
  await expect(main.getByTestId('import-next')).toContainText('analyze your game.');
  await openPage(page, 'All games');
  await expect(main.getByText('1 game is waiting for analysis.')).toBeVisible();
  await expect(main.getByTestId('whose-numbers')).toHaveText('Only haseebis');

  await main.getByRole('button', { name: 'Analyze 1 game' }).click();
  await expect(main.getByText('All 1 games are analyzed.')).toBeVisible({ timeout: 120_000 });

  await picker.selectOption('haseebatchess');
  await expect(
    main.getByText(`${month.games.length} games are waiting for analysis.`),
  ).toBeVisible();
  await expect(main.getByTestId('stat-tiles')).toContainText(`0 / ${month.games.length}`);
  await page.reload();
  await expect(picker).toHaveValue('haseebatchess');

  // Together only when the player asks for it, and that choice stays too.
  await picker.selectOption('');
  await expect(main.getByTestId('whose-numbers')).toHaveText('All accounts together');
  await expect(main.getByTestId('stat-tiles')).toContainText(`1 / ${month.games.length + 1}`);
  await page.reload();
  await expect(main.getByTestId('whose-numbers')).toHaveText('All accounts together');

  // A browser from before this rule never chose: it gets the account with the most games.
  await page.evaluate(() => localStorage.removeItem('movetrace:account'));
  await page.reload();
  await expect(picker).toHaveValue('haseebatchess');

  // On a laptop the picker fits in the one row of the header, also with the longest menu.
  await picker.selectOption('haseebis');
  await openPage(page, 'Puzzles');
  for (const width of [1220, 1280, 1366, 1540]) {
    await page.setViewportSize({ width, height: 720 });
    const header = (await page.locator('.header').boundingBox())!;
    expect(header.height, `header at ${width}`).toBeLessThan(70);
  }

  if (process.env.SHOTS) {
    await page.goto('/#/games');
    const shot = (name: string) => page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
    await page.setViewportSize({ width: 1280, height: 760 });
    await picker.selectOption('haseebis');
    await expect(main.getByTestId('whose-numbers')).toHaveText('Only haseebis');
    await shot('games-laptop');
    await openPage(page, 'Import');
    await expect(main.getByTestId('shown-account')).toBeVisible();
    await shot('import-laptop');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/#/games');
    await expect(main.getByTestId('whose-numbers')).toBeVisible();
    await shot('games-phone');
    await page.setViewportSize({ width: 1000, height: 760 });
    await shot('games-tablet');
  }
});
