import { expect, test, type Page } from '@playwright/test';

/*
 * Deja vu (D-130 to D-133): the costliest position first with the usual move and the better
 * one, then a drill against the real engine. The analyzed games come in through a backup.
 */

/** The Blackburne Shilling trap: 4. Nxe5 loses to Qg5, 4. Nxd4 is good. */
const TRAP = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2';
const GOOD = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxd4 exd4 5. O-O';

function game(n: number, moves: string, result: 'win' | 'loss') {
  const id = String(300_000 + n);
  return {
    id: `chesscom:${id}`,
    platform: 'chesscom',
    platformGameId: id,
    account: 'tester',
    url: `https://www.chess.com/game/live/${id}`,
    pgn: `[ECOUrl "https://www.chess.com/openings/Italian-Game"]\n\n${moves} *`,
    playedAt: 1_700_000_000_000 + n * 86_400_000,
    timeClass: 'rapid',
    timeControl: '600',
    color: 'white',
    result,
    opponent: 'someone',
    playerRating: 1200,
    opponentRating: 1200,
    openingEco: null,
  };
}

function analysis(g: ReturnType<typeof game>) {
  const plies = g.pgn
    .split('\n\n')[1]!
    .split(' ')
    .filter((t) => /^[A-Za-z]/.test(t)).length;
  const trap = g.pgn.includes('Nxe5');
  return {
    gameId: g.id,
    depth: 14,
    positions: Array.from({ length: plies + 1 }, (_, i) => ({
      eval: { cp: i < 6 ? 30 : trap && i > 6 ? -250 : 60 },
      bestUci: i === 6 ? 'f3d4' : null,
    })),
    analyzedAt: 1,
    ms: 1,
  };
}

const games = [
  game(1, TRAP, 'loss'),
  game(2, TRAP, 'loss'),
  game(3, GOOD, 'win'),
  game(4, TRAP, 'win'),
];
const backup = {
  format: 'movetrace-backup',
  version: 3,
  exportedAt: 1,
  accounts: [],
  games,
  analyses: games.map(analysis),
  mistakes: [],
  attempts: [],
  reviews: [],
  settings: [],
};

async function load(page: Page) {
  await page.goto('/#/settings');
  const main = page.getByRole('main');
  await main.getByLabel('Import a backup').setInputFiles({
    name: 'dejavu.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await main.getByRole('button', { name: "Add what's new" }).click();
  await expect(main.getByTestId('backup')).toContainText('Imported.');
  await page.goto('/#/dejavu');
}

test('deja vu shows the habit, the better move and a drill that remembers rounds', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await load(page);
  const main = page.getByRole('main');
  await expect(main.getByTestId('dejavu-list').getByRole('button').first()).toContainText(
    '4. Nxe5',
  );
  const spot = main.getByTestId('spot');
  await expect(spot).toHaveAttribute('data-status', 'open');
  await expect(main.getByTestId('spot-summary')).toContainText('Better: Nxd4');
  await expect(main.getByTestId('spot-moves')).toContainText('Nxe5');
  await expect(main.getByTestId('spot-status')).toContainText('Same mistake again');

  // The board is big and centered, and the table of moves fits its narrow panel.
  const width = page.viewportSize()!.width;
  const box = (await main.locator('.board-stage .board-wrap').boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThanOrEqual(10);
  const hidden = await main
    .getByTestId('spot-moves')
    .evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth);
  expect(hidden).toBe(0);

  await main.getByTestId('drill-start').click();
  const drill = main.getByTestId('drill');
  const move = main.getByLabel(/type a move/i);
  // The usual mistake is refused with a reason.
  await move.fill('Nxe5');
  await move.press('Enter');
  await expect(main.getByTestId('drill-wrong')).toContainText("Nxe5 isn't it", { timeout: 60_000 });

  /** Plays the engine's own move until the round ends. */
  async function round() {
    for (let i = 0; (await drill.getAttribute('data-phase')) !== 'round-done'; i++) {
      await expect(drill).toHaveAttribute('data-step', String(i));
      await move.fill((await drill.getAttribute('data-best'))!);
      await move.press('Enter');
      await expect(drill).toHaveAttribute('data-step', String(i + 1), { timeout: 60_000 });
    }
  }
  await round();
  await expect(main.getByTestId('drill-rounds')).toContainText('0 of 3');
  for (const n of [1, 2]) {
    await main.getByTestId('drill-next').click();
    await round();
    await expect(main.getByTestId('drill-rounds')).toContainText(`${n} of 3`);
  }
  // Clean rounds are kept when the page is left halfway.
  await page.reload();
  await main.getByTestId('drill-start').click();
  await expect(main.getByTestId('drill-rounds')).toContainText('2 of 3');
  await round();
  await expect(drill).toContainText('Drill done.');
  await main.getByRole('button', { name: 'Back to the position' }).click();
  await expect(main.getByTestId('since-drill')).toBeVisible();
});
