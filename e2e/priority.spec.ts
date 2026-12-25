import { expect, test, type Page } from '@playwright/test';

/*
 * The training priority on the home page (D-250 to D-253): one recommendation with its
 * evidence, the exercise behind it, the week, and practice in later games. The scores are
 * made up, so one player errs far more than the opponents and the other one exactly as much.
 */
const DAY = 86_400_000;
/** 4. Nxe5 loses to Qg5, 4. Nxd4 is good. */
const TRAP = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2';
const GOOD = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxd4 exd4 5. O-O d6';
/** Another slip on move 4, in another opening. */
const OTHER = '1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. g4 Nxg4 5. e4 dxe4';
const SLIPS: Record<string, { fen: string; san: string; uci: string; best: string }> = {
  [TRAP]: {
    fen: 'r1bqkbnr/pppp1ppp/8/4p3/2BnP3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
    san: 'Nxe5',
    uci: 'f3e5',
    best: 'f3d4',
  },
  [OTHER]: {
    fen: 'rnbqkb1r/ppp2ppp/4pn2/3p4/2PP4/2N5/PP2PPPP/R1BQKBNR w KQkq - 2 4',
    san: 'g4',
    uci: 'g2g4',
    best: 'c4d5',
  },
};

/** One analyzed game a day, the last one yesterday. `equal`: the opponents err as much. */
function backup(moves: string[], equal: boolean, attempts: object[] = []) {
  const now = Date.now();
  const games = moves.map((m, i) => ({
    id: `chesscom:${400_000 + i}`,
    platform: 'chesscom',
    platformGameId: String(400_000 + i),
    account: 'tester',
    url: `https://www.chess.com/game/live/${400_000 + i}`,
    pgn: `${m} *`,
    playedAt: now - (moves.length - i) * DAY,
    timeClass: 'rapid',
    timeControl: '600',
    color: 'white',
    result: 'win',
    opponent: `opponent${i}`,
    playerRating: 1200,
    opponentRating: 1210,
    openingEco: null,
  }));
  return {
    format: 'movetrace-backup',
    version: 3,
    exportedAt: now,
    accounts: [],
    games,
    analyses: games.map((g, i) => ({
      gameId: g.id,
      depth: 14,
      positions: Array.from({ length: 11 }, (_, ply) => ({
        eval: {
          cp:
            ply < 4 ? 0 : ply < 7 ? (equal ? 600 : 0) : moves[i] === GOOD ? 600 : equal ? 0 : -600,
        },
        // 'd7d6': what Black missed on move 2, when the opponents err too.
        bestUci: ply === 6 ? (SLIPS[moves[i]!]?.best ?? 'f3d4') : ply === 3 ? 'd7d6' : null,
      })),
      analyzedAt: 1,
      ms: 1,
    })),
    mistakes: games.flatMap((g, i) => {
      const slip = SLIPS[moves[i]!];
      if (!slip) return [];
      return {
        id: `${g.id}:6`,
        gameId: g.id,
        ply: 6,
        fenBefore: slip.fen,
        playedSan: slip.san,
        playedUci: slip.uci,
        bestUci: slip.best,
        kind: equal ? 'missed_win' : 'blunder',
        winBefore: equal ? 90 : 50,
        winAfter: equal ? 50 : 10,
        drop: 40,
        phase: 'opening',
        clockSeconds: null,
        motifs: [],
        positionKey: slip.fen.split(' ').slice(0, 4).join(' '),
        structureKey: 'x',
      };
    }),
    attempts,
    reviews: [],
    settings: [],
  };
}

async function load(page: Page, data: object) {
  await page.goto('/#/settings');
  const main = page.getByRole('main');
  await main.getByLabel('Import a backup').setInputFiles({
    name: 'priority.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  });
  await main.getByRole('button', { name: "Add what's new" }).click();
  await expect(main.getByTestId('backup')).toContainText('Imported.');
  await page.goto('/#/overview');
}

test('a repeated mistake is the priority when the opponents err as much', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const moves = Array.from({ length: 28 }, (_, i) => (i % 2 ? GOOD : TRAP));
  // Practiced after the first ten games.
  const practice = [
    {
      puzzleId: 'chesscom:400000:6',
      solved: true,
      secondsTaken: 9,
      attemptedAt: Date.now() - 17.5 * DAY,
    },
  ];
  await load(page, backup(moves, true, practice));
  const main = page.getByRole('main');
  const step = main.getByTestId('next-step');
  await expect(step.getByRole('heading')).toHaveText('Stop playing Nxe5 here');
  await expect(main.getByTestId('plan-evidence')).toContainText('You went wrong 14 times');
  await expect(main.getByTestId('week')).toContainText('6 games');
  await expect(main.getByTestId('week')).toContainText('came up again');

  await step.getByRole('button', { name: 'Drill it' }).click();
  await expect(main.getByTestId('drill')).toBeVisible();

  await page.goto('/#/progress?view=practice');
  await expect(main.getByTestId('carry-over')).toContainText('After you practiced them');
  expect(errors).toEqual([]);
});

test('a clear gap to the opponents is the priority, with ten puzzles of it', async ({ page }) => {
  await load(
    page,
    backup(
      Array.from({ length: 24 }, (_, i) => (i % 2 ? OTHER : TRAP)),
      false,
    ),
  );
  const main = page.getByRole('main');
  const step = main.getByTestId('next-step');
  await expect(step.getByRole('heading')).toHaveText('Fix your openings');
  await expect(main.getByTestId('plan-trend')).toContainText('Measured in 24 games');
  await step.getByRole('button', { name: /Practice \d+ of these/ }).click();
  await expect(page).toHaveURL(/session=focus/);
  await expect(main).toContainText('Training priority');

  await page.goto('/#/mistakes');
  await main.getByText(/Your( \d)? weak spots?:/).click();
  const row = main.getByTestId('weakness-table').getByRole('row', { name: /in the opening/ });
  await expect(row).toContainText('You more often');

  // More of the same from Lichess, with the reason (D-300).
  await main
    .getByTestId('weak-spots')
    .getByRole('link', { name: 'More from Lichess' })
    .first()
    .click();
  await expect(main.getByTestId('practice')).toHaveAttribute('data-status', 'solving');
  await expect(main.getByTestId('practice-theme')).toHaveValue('opening');
  await expect(main.getByTestId('practice-about')).toContainText('A weak spot of yours.');
});

test('with every puzzle solved, the app says when the next one comes back (D-478)', async ({
  page,
}) => {
  const data = backup([TRAP, OTHER], false);
  const review = { intervalDays: 3, ease: 2.5, successStreak: 2, retired: false };
  await load(page, {
    ...data,
    reviews: data.mistakes.map((m, i) => ({
      ...review,
      puzzleId: (m as { id: string }).id,
      dueAt: Date.now() + (3 + i) * DAY,
    })),
  });
  const main = page.getByRole('main');
  await expect(main.getByTestId('next-step').getByRole('heading')).toHaveText('All caught up');
  await page.goto('/#/puzzles');
  await expect(main.getByTestId('all-done')).toContainText(
    'All done for now. The next puzzle comes back in 3 days.',
  );
  // The themes and sessions stay, for whoever wants more of them.
  await expect(main.getByTestId('theme-picker')).toBeVisible();
  await main.getByRole('button', { name: 'Practice with Lichess puzzles' }).click();
  await expect(main.getByTestId('practice')).toHaveAttribute('data-status', 'solving');
});
