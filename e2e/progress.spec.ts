import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * The Trends view on the Progress page (D-390, D-391): the answer from the rating, the choices
 * that stay in the address, what changed in the moves, and an account that has no analysis.
 * The moves are the sample games'; the ratings and the engine's scores are made up.
 */
const { games: sample } = JSON.parse(
  readFileSync(
    new URL('../packages/core/test/fixtures/chesscom-month.json', import.meta.url),
    'utf8',
  ),
) as { games: { pgn: string }[] };

const plies = (pgn: string) =>
  pgn
    .replace(/^\[.*\]$/gm, '')
    .replace(/\{[^}]*\}/g, '')
    .split(/\s+/)
    .filter((t) => t && !/^(\d+\.+|1-0|0-1|1\/2-1\/2|\*)$/.test(t)).length;

const DAY = 86_400_000;

/**
 * 130 games, the newest 60 analyzed. The player wins two of three games, so the rating goes up
 * far more than luck would. In the older half of the analyzed games they slip in the endgame.
 */
function backup({ analyzed = 60, account = 'tester', first = 500_000 } = {}) {
  let rating = 1200;
  const games = Array.from({ length: 130 }, (_, i) => {
    const opponentRating = rating + ((i * 7) % 40) - 20;
    const win = i % 3 !== 0;
    rating += win ? 8 : -8;
    return {
      id: `chesscom:${first + i}`,
      platform: 'chesscom',
      platformGameId: String(first + i),
      account,
      url: 'https://www.chess.com/game/live/1',
      pgn: sample[i % sample.length]!.pgn,
      playedAt: Date.now() - (130 - i) * DAY,
      timeClass: 'rapid',
      timeControl: '600',
      color: 'white',
      result: win ? 'win' : 'loss',
      opponent: `opponent${i}`,
      playerRating: rating,
      opponentRating,
      openingEco: null,
    };
  });
  const analyses = games.slice(130 - analyzed).map((g, i) => {
    let mine = 0;
    const cps = [0];
    for (let ply = 0; ply < plies(g.pgn); ply++) {
      const slip = i < analyzed / 2 && ply > 50 && ply % 14 === 0;
      if (ply % 2 === 0) mine -= slip ? 200 : (ply + i) % 9;
      else mine += mine < 0 ? 25 : 0;
      cps.push(mine);
    }
    return {
      gameId: g.id,
      depth: 14,
      positions: cps.map((cp) => ({ eval: { cp }, bestUci: 'a1a1' })),
      analyzedAt: 1,
      ms: 1,
    };
  });
  return {
    format: 'movetrace-backup',
    version: 2,
    exportedAt: 1,
    accounts: [
      { id: `chesscom:${account}`, platform: 'chesscom', username: account, lastImportedAt: 1 },
    ],
    games,
    analyses,
    mistakes: [],
    attempts: [],
    reviews: [],
    settings: [],
  };
}

async function load(page: Page, data: object) {
  await page.goto('/#/settings');
  const main = page.getByRole('main');
  await main.getByLabel('Import a backup').setInputFiles({
    name: 'progress.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  });
  await main.getByRole('button', { name: "Add what's new" }).click();
  await expect(main.getByTestId('backup')).toContainText('Imported.');
}

test('the rating answers, and the moves say what changed', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // These games have no blunders. A chart with one value everywhere must still be drawn.
  page.on('console', (m) => {
    if (m.text().includes('NaN')) errors.push(m.text());
  });
  await load(page, backup());
  const main = page.getByRole('main');
  // The same answer on the home page.
  await page.goto('/#/overview');
  await expect(main.getByTestId('trend')).toContainText('Yes, you are getting better.');
  await main.getByRole('link', { name: 'See your progress' }).click();

  const rating = main.getByTestId('rating-trend');
  await expect(rating).toContainText('Yes, you are getting better.');
  await expect(rating).toContainText(/went up \d+ points in your last 100 games/);
  await expect(rating).toContainText(/Over all 130 games it went up \d+ points, which is more/);
  await expect(rating.getByTestId('rating-facts')).toContainText(/\d+ won, 0 drawn, \d+ lost/);

  // Only 60 games are analyzed, so the moves compare 30 with 30, and the page says so.
  const moves = main.getByTestId('improvement');
  await expect(moves).toContainText('Your last 30 analyzed rapid games against the 30 before');
  await expect(moves).toContainText('needs 140 more');
  await expect(moves).toContainText(/Clearly better: .*endgame accuracy/);
  const changes = moves.getByTestId('play-changes');
  await expect(changes.getByRole('row', { name: /^Endgame accuracy/ })).toContainText('Better by');
  await expect(changes.getByRole('row', { name: /^Opening accuracy/ })).toContainText('no change');

  // Another number of games changes both parts, and stays after a look at another view.
  await main.getByRole('button', { name: 'Last 20 games' }).click();
  await expect(rating).toContainText('in your last 20 games');
  await expect(moves).toContainText('Your last 20 analyzed rapid games');
  await main.getByRole('link', { name: 'Tutor' }).click();
  await expect(main.getByTestId('peers')).toBeVisible();
  await main.getByRole('link', { name: 'Trends' }).click();
  await expect(main.getByRole('button', { name: 'Last 20 games' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await main.getByRole('button', { name: 'All games' }).click();
  await expect(rating).toContainText('in your last 130 games');

  // The table has every number of the chart, and a link to each game.
  await rating.getByText('Show the numbers').click();
  await expect(rating.getByRole('row')).toHaveCount(131);
  // A click on the chart opens that game.
  const chart = rating.getByRole('img');
  const box = (await chart.boundingBox())!;
  await chart.click({ position: { x: box.width / 2, y: box.height / 2 } });
  await expect(page).toHaveURL(/#\/review\?game=chesscom/);

  await page.goBack();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(moves).toBeVisible();
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways).toBe(0);
  expect(errors).toEqual([]);
});

test('the rating needs no analysis, and two accounts are never one rating', async ({ page }) => {
  await load(page, backup({ analyzed: 0 }));
  const main = page.getByRole('main');
  await page.goto('/#/progress');
  const rating = main.getByTestId('rating-trend');
  await expect(rating).toContainText('Yes, you are getting better.');
  await expect(main.getByTestId('nothing-yet')).toContainText(/Analyze .*rapid games/);

  await load(page, backup({ analyzed: 0, account: 'second', first: 600_000 }));
  await page.goto('/#/progress');
  await page.getByTestId('account-picker').selectOption('');
  await expect(rating).toContainText('each account has its own rating');
  await page.getByTestId('account-picker').selectOption('second');
  await expect(rating).toContainText('Your rapid rating went up');
});
