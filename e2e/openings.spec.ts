import { expect, test, type Page } from '@playwright/test';

/*
 * Opening highlights follow the colour and time control filters, and clicking any
 * highlight opens that opening's details (D-073). The games come in through a backup file.
 */

const OPENINGS = {
  'Italian Game': 'Italian-Game',
  'London System': 'London-System',
  'Sicilian Defense': 'Sicilian-Defense',
  'French Defense': 'French-Defense',
};

let n = 0;
function games(
  k: number,
  color: 'white' | 'black',
  timeClass: 'blitz' | 'rapid',
  opening: keyof typeof OPENINGS,
  result: 'win' | 'loss',
) {
  return Array.from({ length: k }, () => {
    const id = String(100_000 + n++);
    return {
      id: `chesscom:${id}`,
      platform: 'chesscom',
      platformGameId: id,
      account: 'tester',
      url: `https://www.chess.com/game/live/${id}`,
      pgn: `[ECOUrl "https://www.chess.com/openings/${OPENINGS[opening]}"]\n\n1. e4 e5 *`,
      playedAt: 1_700_000_000_000 + n * 60_000,
      timeClass,
      timeControl: timeClass === 'blitz' ? '180' : '600',
      color,
      result,
      opponent: 'someone',
      playerRating: 1200,
      opponentRating: 1200,
      openingEco: null,
    };
  });
}

const backup = {
  format: 'movetrace-backup',
  version: 2,
  exportedAt: 1,
  accounts: [],
  games: [
    ...games(5, 'white', 'rapid', 'Italian Game', 'win'),
    ...games(5, 'white', 'blitz', 'London System', 'loss'),
    ...games(6, 'black', 'blitz', 'Sicilian Defense', 'win'),
    ...games(5, 'black', 'rapid', 'French Defense', 'loss'),
  ],
  analyses: [],
  mistakes: [],
  attempts: [],
  reviews: [],
  settings: [],
};

async function filters(page: Page, color: string, timeClass: string) {
  const bar = page.getByRole('main').locator('.filters');
  await bar.getByLabel('Playing as').selectOption(color);
  await bar.getByLabel('Time control').selectOption(timeClass);
}

/** The highlights shown, as "opening as color", after checking each opens its details. */
async function clickEveryHighlight(page: Page) {
  const main = page.getByRole('main');
  const tiles = main.getByTestId('opening-highlights').getByRole('button');
  const shown: string[] = [];
  for (let i = 0; i < (await tiles.count()); i++) {
    const tile = tiles.nth(i);
    const opening = (await tile.locator('strong').innerText()).trim();
    const color = /as (white|black)/.exec(await tile.innerText())![1]!;
    await tile.click();
    await expect(main.getByTestId('opening-detail').getByRole('heading')).toHaveText(
      `${opening} as ${color}`,
    );
    shown.push(`${opening} as ${color}`);
  }
  return shown;
}

test('opening highlights follow both filters and each opens its details', async ({ page }) => {
  await page.goto('/#/settings');
  const main = page.getByRole('main');
  await main.getByLabel('Import a backup').setInputFiles({
    name: 'openings.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await main.getByRole('button', { name: "Add what's new" }).click();
  await expect(main.getByTestId('backup')).toContainText('Imported.');

  await page.getByRole('navigation').getByRole('button', { name: 'Openings' }).click();
  await main.getByRole('link', { name: 'All openings' }).click();
  await expect(main.getByTestId('opening-highlights')).toBeVisible();

  await filters(page, 'white', '');
  expect(await clickEveryHighlight(page)).toEqual([
    'Italian Game as white',
    'London System as white',
  ]);

  await filters(page, 'black', '');
  expect(await clickEveryHighlight(page)).toEqual([
    'Sicilian Defense as black',
    'French Defense as black',
  ]);

  await filters(page, '', 'blitz');
  expect(await clickEveryHighlight(page)).toEqual([
    'Sicilian Defense as black',
    'London System as white',
  ]);

  await filters(page, 'white', 'rapid');
  expect(await clickEveryHighlight(page)).toEqual(['Italian Game as white']);
  // A filter that hides the selected opening hides its details too.
  await filters(page, 'black', 'rapid');
  await expect(main.getByTestId('opening-detail')).toHaveCount(0);

  // Reset: the combined results come back.
  await filters(page, '', '');
  expect(await clickEveryHighlight(page)).toEqual([
    'Sicilian Defense as black',
    'French Defense as black',
  ]);
});
