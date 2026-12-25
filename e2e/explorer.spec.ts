import { expect, test, type Page } from '@playwright/test';
import { openPage } from './nav';

/*
 * The Openings page's insights and explorer (D-100, D-101): an insight links to its position,
 * the board follows any move, and Lichess's numbers show after a login. Lichess is faked: the
 * test answers its login page, its token address and its explorer.
 */

let n = 0;
/** k games with these moves. `win` is the engine's score (White's view) before each ply. */
function games(
  k: number,
  color: 'white' | 'black',
  moves: string,
  opening: string,
  result: 'win' | 'loss' | 'draw',
  cps?: number[],
) {
  const sans = moves.split(' ');
  const text = sans.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m)).join(' ');
  return Array.from({ length: k }, () => {
    const platformGameId = String(200_000 + n++);
    const id = `chesscom:${platformGameId}`;
    return {
      game: {
        id,
        platform: 'chesscom',
        platformGameId,
        account: 'tester',
        url: `https://www.chess.com/game/live/${platformGameId}`,
        pgn: `[ECOUrl "https://www.chess.com/openings/${opening}"]\n\n${text} *`,
        playedAt: 1_790_000_000_000 + n * 3_600_000,
        timeClass: 'rapid',
        timeControl: '600',
        color,
        result,
        opponent: `opponent${n}`,
        playerRating: 1250,
        opponentRating: 1240 + (n % 50),
        openingEco: null,
      },
      analysis: cps && {
        gameId: id,
        depth: 14,
        positions: [...sans, ''].map((_, i) => ({
          eval: { cp: cps[i] ?? cps[cps.length - 1]! },
          bestUci: i === 2 ? 'g1f3' : 'a2a3',
        })),
        analyzedAt: 1,
        ms: 1,
      },
    };
  });
}

const all = [
  ...games(9, 'white', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4', 'Italian-Game', 'win', [30]),
  // The newest games with 1. e4 e5: a mistake that is not fixed.
  ...games(
    5,
    'white',
    'e4 e5 Qh5 Nc6 Bc4 g6 Qf3 Nf6',
    'Kings-Pawn-Opening',
    'loss',
    [30, 30, 30, -110],
  ),
  ...games(8, 'white', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6', 'Sicilian-Defense', 'loss', [30]),
  ...games(7, 'black', 'e4 e5 Nf3 Nc6 Bb5 a6', 'Ruy-Lopez-Opening', 'win'),
  ...games(6, 'black', 'd4 d5 c4 e6 Nc3 Nf6', 'Queens-Gambit-Declined', 'draw'),
];
const backup = {
  format: 'movetrace-backup',
  version: 2,
  exportedAt: 1,
  accounts: [],
  games: all.map((g) => g.game),
  analyses: all.flatMap((g) => g.analysis ?? []),
  mistakes: [],
  attempts: [],
  reviews: [],
  settings: [],
};

/** Shaped like Lichess's documented answer; the numbers are made up. */
function answer(play: string) {
  const move = (uci: string, san: string, white: number, draws: number, black: number) => ({
    uci,
    san,
    averageRating: 1450,
    white,
    draws,
    black,
    game: null,
    opening: null,
  });
  const moves =
    play === 'e2e4,e7e5'
      ? [
          move('g1f3', 'Nf3', 5_100_000, 400_000, 4_500_000),
          move('f1c4', 'Bc4', 1_300_000, 90_000, 1_110_000),
          move('d1h5', 'Qh5', 210_000, 10_000, 230_000),
        ]
      : [move('e2e4', 'e4', 500, 40, 460)];
  const sum = (k: 'white' | 'draws' | 'black') => moves.reduce((s, m) => s + m[k], 0);
  return {
    opening: null,
    white: sum('white'),
    draws: sum('draws'),
    black: sum('black'),
    moves,
    topGames: [],
    recentGames: [],
  };
}

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE',
};

async function fakeLichess(page: Page) {
  const asked: { play: string | null; auth: string | undefined }[] = [];
  await page.route('https://lichess.org/oauth?*', (route) => {
    const q = new URL(route.request().url()).searchParams;
    const back = new URL(q.get('redirect_uri')!);
    back.search = new URLSearchParams({ code: 'code1', state: q.get('state')! }).toString();
    return route.fulfill({ status: 302, headers: { Location: back.href } });
  });
  await page.route('https://lichess.org/api/token', (route) =>
    route.fulfill({
      headers: cors,
      json: { token_type: 'Bearer', access_token: 'lio_test', expires_in: 1 },
    }),
  );
  await page.route('https://explorer.lichess.org/**', (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const play = new URL(request.url()).searchParams.get('play');
    asked.push({ play, auth: request.headers().authorization });
    return route.fulfill({ headers: cors, json: answer(play ?? '') });
  });
  return asked;
}

test('opening insights lead into the explorer, with Lichess numbers after a login', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const asked = await fakeLichess(page);
  await page.goto('/#/settings');
  const main = page.getByRole('main');
  await main.getByLabel('Import a backup').setInputFiles({
    name: 'explorer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await main.getByRole('button', { name: "Add what's new" }).click();
  await expect(main.getByTestId('backup')).toContainText('Imported.');
  await openPage(page, 'Openings');

  // The repeated mistake, the line that goes badly, and the repertoire.
  const mistake = main.getByTestId('opening-mistakes').getByRole('listitem');
  await expect(mistake).toHaveCount(1);
  await expect(mistake).toContainText('2. Qh5');
  await expect(mistake).toContainText('Better: Nf3');
  await expect(mistake).toContainText('Went wrong in 5 of 14 games');
  await expect(main.getByTestId('weak-lines')).toContainText('1. e4 c5');
  await expect(main.getByTestId('repertoire-black')).toContainText('Against 1. d4');

  // Its drill is the one of Deja vu, and refuses the usual move (D-523).
  await mistake.getByRole('link', { name: 'Drill it' }).click();
  await expect(main.getByTestId('drill')).toBeVisible();
  const answered = main.getByLabel(/type a move/i);
  await answered.fill('Qh5');
  await answered.press('Enter');
  await expect(main.getByTestId('drill-wrong')).toContainText("Qh5 isn't it", { timeout: 60_000 });
  await page.goBack();

  // Into the explorer, at that position.
  await mistake.getByRole('link', { name: 'Open in the explorer' }).click();
  const path = main.getByTestId('explorer-path');
  await expect(path).toHaveText('1. e4e5');
  await expect(main.getByTestId('explorer-name')).toContainText("King's Pawn Game");
  await expect(main.getByTestId('explorer-moves').locator('tbody tr')).toHaveCount(2);

  // Any move can be played, also one that is in none of the games. Back keeps the line.
  const typed = main.getByPlaceholder('e4 or Nf3');
  await typed.fill('d4');
  await typed.press('Enter');
  await expect(path).toHaveText('1. e4e52. d4');
  await expect(main.getByText('None of your games go further')).toBeVisible();
  await main.getByRole('button', { name: 'Previous move' }).click();
  await main.getByTestId('explorer-moves').getByRole('button', { name: 'Nf3' }).click();
  await expect(path).toHaveText('1. e4e52. Nf3');
  await main.getByRole('button', { name: 'Previous move' }).click();
  await expect(main.getByTestId('explorer-games').getByRole('listitem')).toHaveCount(8);

  // Masters need no login.
  await main.getByRole('button', { name: 'Masters' }).click();
  await expect(main.getByTestId('compare')).toContainText('So do most masters');
  // The panel beside the board is narrow; the table still fits in it.
  await page.setViewportSize({ width: 1366, height: 650 });
  expect(
    await main
      .getByTestId('reference-moves')
      .evaluate((t) => t.scrollWidth - t.parentElement!.clientWidth),
  ).toBeLessThanOrEqual(0);
  expect(asked.splice(0)).toEqual([{ play: 'e2e4,e7e5', auth: undefined }]);

  // Players do: nothing is asked before the login; after it, the same position is back.
  await main.getByRole('button', { name: 'Lichess players' }).click();
  await expect(main.getByTestId('connect-lichess')).toBeVisible();
  expect(asked).toEqual([]);
  await main.getByRole('button', { name: 'Connect Lichess' }).click();
  await expect(page).toHaveURL(/\/#\/openings\?.*view=explorer/);
  await expect(path).toHaveText('1. e4e5');
  await main.getByRole('button', { name: 'Lichess players' }).click();
  await expect(main.getByTestId('reference-moves').locator('tbody tr')).toHaveCount(3);
  await expect(main.getByTestId('compare')).toContainText(
    'You usually play Nf3. So do most players at this level',
  );
  expect(asked).toEqual([{ play: 'e2e4,e7e5', auth: 'Bearer lio_test' }]);

  // On a phone nothing sticks out of the page.
  await page.setViewportSize({ width: 390, height: 844 });
  const sideways = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  expect(await sideways()).toBe(0);

  await main.getByRole('button', { name: 'Disconnect Lichess' }).click();
  await expect(main.getByTestId('connect-lichess')).toBeVisible();
  await main.getByRole('link', { name: 'Overview' }).click();
  await expect(mistake).toHaveCount(1);
  expect(await sideways()).toBe(0);
  expect(errors).toEqual([]);
});
