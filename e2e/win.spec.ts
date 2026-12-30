import { expect, test, type Page } from '@playwright/test';
import { main, solve } from './practice';

/*
 * "Win it back" (D-525): games that were winning and not won, played on against the real
 * engine. Both lines end in a quick mate, so the test stays short. The analyzed games come in
 * through a backup.
 */

/** 4. Qxf7 is mate. In the game White played 4. Nf3 and lost the queen. */
const SCHOLAR = {
  moves: '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Nf3 Nxh5 5. O-O d6',
  /** For White, before each move and after the last one. */
  evals: [30, 30, 30, 20, 20, 0, { mate: 1 }, -900, -900, -900, -900],
};
/** 6. Bxf7+ Ke7 7. Nd5 is mate. In the game White took the bishop back. */
const LEGAL = {
  moves: '1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1 6. Nxd1 dxe5 7. O-O Nf6',
  evals: [30, 30, 40, 40, 60, 60, 60, 60, 90, 90, { mate: 2 }, -400, -500, -500, -500],
};
const WON = {
  moves: '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#',
  evals: [30, 30, 0, 0, 0, 0, { mate: 1 }, { mate: 0 }],
};

function game(n: number, { moves }: { moves: string }, result: 'win' | 'loss', opponent: string) {
  const id = String(300_000 + n);
  return {
    id: `chesscom:${id}`,
    platform: 'chesscom',
    platformGameId: id,
    account: 'tester',
    url: `https://www.chess.com/game/live/${id}`,
    pgn: `[Termination "${result === 'win' ? 'tester' : opponent} won by resignation"]\n\n${moves} *`,
    playedAt: 1_700_000_000_000 + n * 86_400_000,
    timeClass: 'rapid',
    timeControl: '600',
    color: 'white',
    result,
    opponent,
    playerRating: 1200,
    opponentRating: 1200,
    openingEco: null,
  };
}

const lines = [WON, LEGAL, SCHOLAR];
const games = [
  game(1, WON, 'win', 'beaten'),
  game(2, LEGAL, 'loss', 'legal'),
  game(3, SCHOLAR, 'loss', 'scholar'),
];
const backup = {
  format: 'movetrace-backup',
  version: 3,
  exportedAt: 1,
  accounts: [
    { id: 'chesscom:tester', platform: 'chesscom', username: 'tester', lastImportedAt: 1 },
  ],
  games,
  analyses: games.map((g, i) => ({
    gameId: g.id,
    depth: 14,
    positions: lines[i]!.evals.map((e) => ({
      eval: typeof e === 'number' ? { cp: e } : e,
      bestUci: null,
    })),
    analyzedAt: 1,
    ms: 1,
  })),
  mistakes: [],
  attempts: [],
  reviews: [],
  settings: [],
};

async function load(page: Page) {
  await page.goto('/#/settings');
  const main = page.getByRole('main');
  await main.getByLabel('Import a backup').setInputFiles({
    name: 'win.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await main.getByRole('button', { name: "Add what's new" }).click();
  await expect(main.getByTestId('backup')).toContainText('Imported.');
}

test('a win that slipped is played on until it is won back', async ({ page }) => {
  await load(page);
  const main = page.getByRole('main');
  const board = main.getByTestId('win-back');
  const move = main.getByLabel(/type a move/i);
  const play = async (san: string) => {
    await expect(board).toHaveAttribute('data-phase', 'yours');
    await move.fill(san);
    await move.press('Enter');
  };

  // The newest one is the first thing on the home page.
  await page.goto('/#/');
  await expect(main.getByRole('heading', { name: 'Win this game' })).toBeVisible();
  await expect(main.getByTestId('plan-evidence')).toContainText('winning here against scholar');
  await expect(main.getByTestId('win-why')).toHaveText(
    "You were winning in 3 games and didn't win 2 of them.",
  );
  await main.getByRole('button', { name: 'Play it out' }).click();

  // The move that gives the win away is said at once, and it can be taken back.
  await play('Qxe5+');
  await expect(main.getByTestId('win-slip')).toContainText('Qxe5+ lets the win slip');
  await expect(main.getByTestId('win-story')).toBeHidden();
  await play('Qxf7#');
  const done = main.getByTestId('win-done');
  await expect(done).toContainText('Checkmate, won back');
  await expect(done).toContainText('With 1 slip, so it comes up again later.');
  await expect(main.getByTestId('win-story')).toContainText('In the game you played 4. Nf3');
  await expect(main.getByTestId('win-count')).toHaveText('0 of 2 won back');

  // The other game: Stockfish answers, and the round goes on.
  await main.getByTestId('win-next').click();
  await expect(main.getByTestId('win-back')).toContainText('You were winning against legal');
  await play('Bxf7+');
  await expect(board).toHaveAttribute('data-held', '1');
  await play('Nd5#');
  await expect(done).toContainText('Without a single slip.');
  await expect(main.getByTestId('win-count')).toHaveText('1 of 2 won back');
  await expect(main.getByTestId('win-list')).toContainText('Won back 1');

  // One a day: the home page goes on with the usual advice.
  await page.goto('/#/');
  await expect(main.getByTestId('next-step')).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Win this game' })).toBeHidden();
  // The next day it is there again, also in a tab that stayed open (D-528).
  await page.clock.setFixedTime(Date.now() + 86_400_000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(main.getByRole('heading', { name: 'Win this game' })).toBeVisible();

  // It is saved: the next visit starts with the one that took a slip.
  await page.reload();
  await page.goto('/#/win');
  await expect(board).toContainText('You were winning against scholar');
  await expect(main.getByTestId('win-count')).toHaveText('1 of 2 won back');
});

test('new games are analyzed by themselves, and the headline stays (D-528)', async ({ page }) => {
  // Chess.com answers once the page has been open for a while.
  let answer = () => {};
  const waited = new Promise<void>((resolve) => (answer = resolve));
  const month = new Date().toISOString().slice(0, 7).replace('-', '/');
  const newcomer = {
    url: 'https://www.chess.com/game/live/300009',
    pgn: `${SCHOLAR.moves} *`,
    time_control: '600',
    end_time: Math.floor(Date.now() / 1000) - 3600,
    time_class: 'rapid',
    rules: 'chess',
    white: { username: 'tester', rating: 1200, result: 'resigned' },
    black: { username: 'newcomer', rating: 1200, result: 'win' },
  };
  await page.route('https://api.chess.com/**', async (route) => {
    await waited;
    const url = route.request().url();
    await route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: url.endsWith('/archives')
        ? { archives: [url.replace('/archives', `/${month}`)] }
        : { games: [newcomer] },
    });
  });

  await load(page);
  const main = page.getByRole('main');
  await page.goto('/#/settings');
  await main.getByLabel('When I open Movetrace').selectOption('analyze');
  await page.goto('/#/');
  await page.reload();
  const why = main.getByTestId('plan-evidence');
  await expect(why).toContainText('winning here against scholar');
  // Every headline from here on.
  await page.evaluate(() => {
    const seen = new Set<string>();
    const look = () => {
      seen.add(document.querySelector('h1')?.textContent ?? '');
      document.body.dataset.seen = [...seen].join(', ');
      requestAnimationFrame(look);
    };
    look();
  });
  await page.waitForTimeout(4_500);
  answer();

  // The new game was winning too. It waits behind a link, once it is analyzed.
  const later = main.getByTestId('plan-later');
  await expect(later).toContainText('win your game against newcomer', { timeout: 60_000 });
  await expect(why).toContainText('winning here against scholar');
  await expect(page.locator('body')).toHaveAttribute('data-seen', 'Win this game');
  await later.getByRole('button').click();
  await expect(why).toContainText('winning here against newcomer');
});

test('what is reached on one device is there on the next (D-629)', async ({ browser }) => {
  const [laptop, phone] = [
    await (await browser.newContext()).newPage(),
    await (await browser.newContext()).newPage(),
  ];
  const account = async (page: Page, button: 'Create account' | 'Log in') => {
    if (button === 'Create account')
      await main(page).getByRole('button', { name: 'New here? Create an account' }).click();
    await main(page).getByLabel('Email').fill('results@example.com');
    await main(page)
      .getByLabel(/^Password/)
      .fill('correct horse battery');
    await main(page).getByRole('button', { name: button, exact: true }).click();
    await expect(page.getByTestId('sync-chip')).toHaveText('Synced');
  };
  const goal = (page: Page) =>
    main(page)
      .getByRole('group', { name: 'Puzzles a day' })
      .getByRole('button', { name: '20', exact: true });
  const syncNow = async (page: Page) => {
    await page.goto('/#/settings');
    const row = page.getByTestId('sync');
    await row.getByRole('button', { name: 'Sync now' }).click();
    await expect(row.getByRole('status')).toContainText('Synced.');
  };
  /** The Lichess puzzles that were tried, and the level after them. */
  const practice = (page: Page) =>
    page.evaluate(
      () =>
        new Promise<{ rating: { games: number }; done: object }>((resolve) => {
          const open = indexedDB.open('movetrace');
          open.onsuccess = () => {
            const get = open.result.transaction('settings').objectStore('settings');
            get.get('lichessPractice').onsuccess = (e) => {
              open.result.close();
              resolve((e.target as IDBRequest).result?.value);
            };
          };
        }),
    );
  // The laptop wins a game back, solves a Lichess puzzle and gets a new daily goal.
  await load(laptop);
  await account(laptop, 'Create account');
  await laptop.goto('/#/win');
  await main(laptop)
    .getByLabel(/type a move/i)
    .fill('Qxf7#');
  await main(laptop)
    .getByLabel(/type a move/i)
    .press('Enter');
  await expect(main(laptop).getByTestId('win-done')).toContainText('Without a single slip.');
  await laptop.goto('/#/puzzles?lichess=fork');
  await solve(laptop);
  await laptop.goto('/#/settings?section=training');
  await goal(laptop).click();
  await syncNow(laptop);

  await load(phone);
  await account(phone, 'Log in');
  expect(await practice(phone)).toEqual(await practice(laptop));
  await phone.goto('/#/win');
  await expect(main(phone).getByTestId('win-back')).toContainText('You were winning against legal');
  await expect(main(phone).getByTestId('win-count')).toHaveText('1 of 2 won back');
  await phone.goto('/#/settings?section=training');
  await expect(goal(phone)).toHaveAttribute('aria-pressed', 'true');

  // And back: the phone solves another one, and the laptop gets it when it is opened again.
  await phone.goto('/#/puzzles?lichess=fork');
  await solve(phone);
  await syncNow(phone);
  await laptop.reload();
  await expect.poll(async () => (await practice(laptop)).rating.games).toBe(2);
  expect(await practice(laptop)).toEqual(await practice(phone));
});
