import { expect, test, type Page } from '@playwright/test';
import { expectDrawing } from './draw';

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
      bestUci: i === 6 ? 'f3d4' : trap && i === 7 ? 'd8g5' : null,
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

async function load(page: Page, data: object = backup) {
  await page.goto('/#/settings');
  const main = page.getByRole('main');
  await main.getByLabel('Import a backup').setInputFiles({
    name: 'dejavu.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  });
  await main.getByRole('button', { name: "Add what's new" }).click();
  await expect(main.getByTestId('backup')).toContainText('Imported.');
  await page.goto('/#/dejavu');
}

test('deja vu shows the habit, the better move and a drill that asks only for what was missed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await load(page);
  const main = page.getByRole('main');
  await expect(main.getByTestId('dejavu-list').getByRole('button').first()).toContainText(
    '4. Nxe5',
  );
  // Nothing reaches an endgame here. The page says so and keeps the buttons.
  const phases = main.getByRole('group', { name: 'Game phase' });
  await phases.getByRole('button', { name: 'Endgame' }).click();
  await expect(main.getByTestId('dejavu-empty')).toContainText(
    'No position repeats in 3 or more of your endgames.',
  );
  await phases.getByRole('button', { name: 'All' }).click();
  const spot = main.getByTestId('spot');
  await expect(spot).toHaveAttribute('data-status', 'open');
  await expect(main.getByTestId('spot-why')).toContainText('Better: Nxd4');
  await expect(main.getByTestId('spot-why')).toContainText("Black's best answer is Qg5");
  await expect(main.getByTestId('spot-moves')).toContainText('Nxe5');
  await expect(main.getByTestId('spot-status')).toContainText('made the same mistake again on');

  // The board is big and centered, and the table of moves fits its narrow panel.
  const width = page.viewportSize()!.width;
  const box = (await main.locator('.board-stage .board-wrap').boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThanOrEqual(10);
  const hidden = await main
    .getByTestId('spot-moves')
    .evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth);
  expect(hidden).toBe(0);
  await expectDrawing(page);

  await main.getByTestId('drill-start').click();
  const drill = main.getByTestId('drill');
  await expect(drill).toBeVisible();
  await expectDrawing(page);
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
  // Only the missed move comes back, not the ones that went right (D-640).
  await expect(main.getByText('One move needed help. Play only that one again.')).toBeVisible();
  await main.getByTestId('drill-next').click();
  await expect(main.getByText('This one needed help before')).toBeVisible();
  await move.fill('Nxd4');
  await move.press('Enter');
  await expect(drill).toContainText('Drill done', { timeout: 60_000 });

  // Without a miss, one time is enough.
  await main.getByTestId('drill-next').click();
  await round();
  await expect(drill).toContainText('Drill done');
  await main.getByRole('button', { name: 'Go back' }).click();
  await expect(main.getByTestId('since-drill')).toBeVisible();
});

test('the moves you repeat are checked without analyzing a single game', async ({ page }) => {
  await load(page, { ...backup, analyses: [] });
  const main = page.getByRole('main');
  // The real engine searches the few positions these games share (D-520). For it the second
  // move of the trap costs the most: 5... Qxg2 wins at once.
  const repeated = main.getByTestId('dejavu-list').getByRole('list', { name: 'Repeated mistakes' });
  await expect(repeated).toContainText('5. Nxf7', { timeout: 60_000 });
  await expect(repeated).toContainText('Went wrong in 3 of 3 games');
  await expect(main.getByTestId('spot-why')).toContainText('best answer is Qxg2');
  await expect(main.getByTestId('repeat-check')).toHaveCount(0);
});

test('what one device found out about them, the next one takes from the account (D-631)', async ({
  browser,
}) => {
  const laptop = await (await browser.newContext()).newPage();
  const phone = await (await browser.newContext()).newPage();
  // The phone has no engine, so everything it knows comes from the laptop.
  await phone.route('**/engine/**', (route) => route.abort());
  const fillIn = async (page: Page) => {
    await page.goto('/#/settings');
    await page.getByLabel('Email').fill('repeats@example.com');
    await page.getByLabel(/^Password/).fill('correct horse battery');
    return page.getByRole('main');
  };
  const expectTrap = async (page: Page) => {
    const main = page.getByRole('main');
    const list = main.getByTestId('dejavu-list').getByRole('list', { name: 'Repeated mistakes' });
    await expect(list).toContainText('5. Nxf7', { timeout: 60_000 });
    await expect(main.getByTestId('spot-why')).toContainText('best answer is Qxg2');
  };

  await load(laptop, { ...backup, analyses: [] });
  await expectTrap(laptop);
  await laptop.goto('/#/settings');
  await laptop.getByRole('button', { name: 'New here? Create an account' }).click();
  await (await fillIn(laptop)).getByRole('button', { name: 'Create account' }).click();
  await expect(laptop.getByTestId('sync-chip')).toHaveText('Synced');

  await (await fillIn(phone)).getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(phone.getByTestId('sync-chip')).toHaveText('Synced');
  await load(phone, { ...backup, analyses: [] });
  await expectTrap(phone);
  await expect(phone.getByRole('main').getByTestId('repeat-check')).toHaveCount(0);
});

/** The same trap, after 3. a3 h6: another position, the same mistake (D-230). */
const LATER = '1. e4 e5 2. Nf3 Nc6 3. a3 h6 4. Bc4 Nd4 5. Nxe5 Qg5 6. Nxf7 Qxg2';

test('the same mistake in two nearly equal positions is one entry, and the drill asks each answer once', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const later = game(8, LATER, 'loss');
  await load(page, {
    ...backup,
    games: [...games, later],
    analyses: [
      ...backup.analyses,
      {
        ...analysis(later),
        positions: Array.from({ length: 13 }, (_, i) => ({
          eval: { cp: i > 8 ? -250 : 30 },
          // Another good move than in the first position, and the same answer to the mistake.
          bestUci: i === 8 ? 'c2c3' : i === 9 ? 'd8g5' : null,
        })),
      },
    ],
  });
  const main = page.getByRole('main');
  const repeated = main.getByTestId('dejavu-list').getByRole('list', { name: 'Repeated mistakes' });
  await expect(repeated.getByRole('listitem')).toHaveCount(1);
  await expect(repeated).toContainText('Went wrong in 4 of 5 games');
  const at = main.getByTestId('spot-switch');
  await expect(at).toContainText('Position 1 of 2');
  await at.getByRole('button', { name: 'Next position' }).click();
  await expect(main.getByText('Move 5 as White')).toBeVisible();

  await main.getByTestId('drill-start').click();
  const drill = main.getByTestId('drill');
  await expect(drill).toContainText('Position 1 of 2');
  const move = main.getByLabel(/type a move/i);
  for (let i = 0; (await drill.getAttribute('data-phase')) !== 'round-done'; i++) {
    await expect(drill).toHaveAttribute('data-step', String(i));
    await move.fill((await drill.getAttribute('data-best'))!);
    await move.press('Enter');
    await expect(drill).toHaveAttribute('data-step', String(i + 1), { timeout: 60_000 });
  }
  await main.getByTestId('drill-next').click();
  await expect(drill).toContainText('Position 2 of 2');
  // Left halfway, it goes on at the second position.
  await page.reload();
  await main.getByTestId('drill-start').click();
  await expect(main.getByTestId('drill-rounds')).toContainText('1 of 2 positions right');
  await expect(drill).toContainText('Position 2 of 2');
});

/*
 * The phase buttons (D-160). Three games with the same pawns from move 9 to the endgame.
 */
const LONG =
  '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Bxc6 dxc6 5. d4 exd4 6. Qxd4 Qxd4 7. Nxd4 Bd7 8. Be3 O-O-O ' +
  '9. Nd2 Nf6 10. O-O-O Re8 11. Rhe1 Bb4 12. a3 Bxd2+ 13. Bxd2 Rd8 14. Bg5 Rhe8 15. Bxf6 gxf6 ' +
  '16. Kb1 Kb8 17. Ka2 Ka7 18. Kb1 Kb8';

/** A short game with other positions than all the rest. */
const QUIET =
  '1. c4 e5 2. g3 Nf6 3. Bg2 d5 4. cxd5 Nxd5 5. Nc3 Nb6 6. Nf3 Nc6 7. O-O Be7 8. d3 O-O';

/** Two mistakes that come back, 4. Nxe5 and 5. d4, and an opening where nothing goes wrong. */
function twoMistakes() {
  const long = [5, 6, 7].map((n) => game(n, LONG, 'win'));
  const quiet = [8, 9, 10].map((n) => game(n, QUIET, 'win'));
  /** An even game, with one bad move or none. */
  const even = (g: (typeof long)[number], bad: number | null) => {
    const a = analysis(g);
    const positions = a.positions.map((_, i) => ({
      eval: { cp: i - 1 === bad ? -250 : 30 },
      bestUci: i === bad ? 'd2d3' : null,
    }));
    return { ...a, positions };
  };
  return {
    ...backup,
    games: [...games, ...long, ...quiet],
    analyses: [
      ...backup.analyses,
      ...long.map((g) => even(g, 8)), // 5. d4
      ...quiet.map((g) => even(g, null)),
    ],
  };
}

test('on a phone the position, its button and the arrows to the next one share the first screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await load(page, twoMistakes());
  const main = page.getByRole('main');
  const drill = main.getByTestId('drill-start');
  await expect(drill).toBeInViewport({ ratio: 1 });
  const first = main.getByText(/^(Nxe5|d4) goes wrong here$/);
  await expect(first).toBeInViewport({ ratio: 1 });
  await expect(main.locator('.board-stage .board-wrap')).toBeInViewport({ ratio: 1 });
  // The arrows go through the mistakes that the phase counts, not the positions that are fine.
  await expect(main.getByLabel('Game phase')).toContainText('All phases (2)');
  await expect(main.getByText('1 of 2', { exact: true })).toBeVisible();
  const nextOne = main.getByRole('button', { name: 'Next repeated position' });
  const mistake = await first.innerText();
  await nextOne.click();
  await expect(first).not.toHaveText(mistake);
  await expect(nextOne).toBeDisabled();
  await main.getByRole('button', { name: 'Previous repeated position' }).click();
  await expect(first).toHaveText(mistake);

  // The drill starts at the board, wherever the button was pressed.
  await page.mouse.wheel(0, 300);
  await drill.click();
  await expect(main.getByText('Find a good move for White')).toBeInViewport({ ratio: 1 });
  await expect(main.locator('.board-stage .board-wrap')).toBeInViewport({ ratio: 1 });
});

test('the list and the filter box stay as they are while the entries change (D-531)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await load(page, twoMistakes());
  const main = page.getByRole('main');
  const filters = main.getByTestId('dejavu-filters');
  await filters.getByText('More filters and sorting').click();
  await expect(filters).toContainText('10 of 10 games');

  // Another entry opens beside the same list: it isn't built anew, so it keeps its place.
  const mistakes = main.getByRole('list', { name: 'Repeated mistakes' });
  await expect(mistakes.getByRole('listitem')).toHaveCount(2);
  const list = await mistakes.elementHandle();
  const other = mistakes.getByRole('button', { pressed: false });
  const move = (await other.locator('strong').innerText()).split(' ')[1]!;
  await other.click();
  await expect(main.getByText(`${move} goes wrong here`)).toBeVisible();
  expect(await list!.evaluate((el) => el.isConnected)).toBe(true);

  // The worker makes the lists for a filter. The box stays open, also when nothing is left.
  await filters.getByLabel('Result').selectOption('loss');
  await expect(filters).toContainText('2 of 10 games');
  await expect(mistakes.getByRole('listitem')).toHaveCount(1);
  await expect(main.getByText('Nxe5 goes wrong here')).toBeVisible();
  await filters.getByLabel('Time control').selectOption('daily');
  await expect(main.getByTestId('dejavu-empty')).toBeVisible();
  await filters.getByRole('button', { name: 'Reset filters' }).click();
  await expect(mistakes.getByRole('listitem')).toHaveCount(2);
  await expect(filters.getByLabel('Result')).toBeVisible();
});

test('the next visit shows the last lists at once, then the new ones (D-620)', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await load(page, twoMistakes());
  const main = page.getByRole('main');
  const filters = main.getByTestId('dejavu-filters');
  await expect(filters).toContainText('10 of 10 games');
  const title = await main.getByText(/^(Nxe5|d4) goes wrong here$/).innerText();

  /** Takes a game away behind the app's back, once the worker has kept its answer. */
  const takeOne = () =>
    page.evaluate(
      () =>
        new Promise<boolean>((resolve, reject) => {
          const open = indexedDB.open('movetrace');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const tx = open.result.transaction(['answers', 'games'], 'readwrite');
            const kept = tx.objectStore('answers').getKey('dejaVu|');
            kept.onsuccess = () => {
              if (kept.result) tx.objectStore('games').delete('chesscom:300010');
            };
            tx.oncomplete = () => {
              open.result.close();
              resolve(!!kept.result);
            };
          };
        }),
    );
  await expect.poll(takeOne).toBe(true);

  // Nothing can be worked out while the worker's file is on its way.
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => (arrive = resolve));
  await page.route('**/heavy.worker*.js', async (route) => {
    await arrived;
    await route.continue();
  });
  await page.reload();
  await expect(main.getByText(title)).toBeVisible();
  await expect(filters).toContainText('10 of 10 games');
  await expectDrawing(page);
  // The new lists come in without a click, and the position on the board stays.
  arrive();
  await expect(filters).toContainText('9 of 9 games');
  await expect(main.getByText(title)).toBeVisible();
});

test('the phase buttons narrow pawn structures and positions down', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const long = [5, 6, 7].map((n) => game(n, LONG, 'win'));
  await load(page, {
    ...backup,
    games: long,
    analyses: long.map((g) => {
      const a = analysis(g);
      // 17. Ka2 (ply 32) goes wrong every time, in the endgame.
      a.positions = a.positions.map((p, i) => ({ ...p, eval: { cp: i > 32 ? -100 : 60 } }));
      return a;
    }),
  });
  const main = page.getByRole('main');
  const phase = (name: string) =>
    main.getByRole('group', { name: 'Game phase' }).getByRole('button', { name });

  await main.getByRole('button', { name: 'Pawn structures' }).click();
  await phase('Endgame').click();
  await expect(phase('Endgame')).toHaveAttribute('aria-pressed', 'true');
  const structure = main.getByTestId('structure');
  await expect(structure).toContainText('in the endgame');
  await expect(structure).toContainText('17. Ka2');
  await expectDrawing(page);
  await phase('Opening').click();
  await expect(structure).toContainText('None of your moves went wrong');
  await expect(structure).toContainText('in the opening');

  // The phase stays when the tab changes.
  await main.getByRole('button', { name: 'Positions', exact: true }).click();
  await expect(phase('Opening')).toHaveAttribute('aria-pressed', 'true');
  await expect(main.getByTestId('spot')).toBeVisible();
});
