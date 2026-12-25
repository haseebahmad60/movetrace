import { expect, test, type Page } from '@playwright/test';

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
  accounts: [],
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

  // It is saved: the next visit starts with the one that took a slip.
  await page.reload();
  await page.goto('/#/win');
  await expect(board).toContainText('You were winning against scholar');
  await expect(main.getByTestId('win-count')).toHaveText('1 of 2 won back');
});
