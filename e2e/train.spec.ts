import { expect, test } from '@playwright/test';
import { openPage } from './nav';
import { fakeChessCom } from './chesscom';

// The main flow: import games, analyze them with Stockfish, get puzzles from the
// mistakes, solve one, then create an account and sync.
test('import, analyze, puzzle, sign up and sync', async ({ page }) => {
  await fakeChessCom(page);
  await page.goto('/');
  expect(await page.evaluate(() => globalThis.crossOriginIsolated)).toBe(true);

  // A first visit lands on the Overview, which says what to do first.
  const main = page.getByRole('main');
  await expect(main.getByTestId('next-step')).toContainText('brings them back on a schedule');
  await main.getByRole('button', { name: 'Import games' }).click();

  // Import: the fixture has 1 rapid, 2 blitz and 1 bullet game.
  await main.getByPlaceholder('username').fill('haseebatchess');
  // Every time control is ticked at first (D-400).
  await main.getByRole('button', { name: 'Import' }).click();
  await expect(main.getByRole('status')).toHaveText('Done. 4 new games from haseebatchess.');

  // After the import the page says what to do next, and one click starts the analysis
  // and moves to the Games page, where the progress shows.
  await main.getByTestId('import-next').getByRole('button', { name: 'Analyze now' }).click();
  const progress = main.getByTestId('analysis-progress');
  await expect(progress).toContainText('Done: 4 games analyzed', { timeout: 240_000 });

  // Stats at the top, and an accuracy for every game instead of "analyzed".
  await expect(main.getByTestId('games-line')).toHaveText('4 games, all analyzed.');
  const accuracyCells = main.locator('tbody td .acc-good, tbody td .acc-ok, tbody td .acc-poor');
  await expect(accuracyCells).toHaveCount(4);
  await expect(accuracyCells.first()).toHaveText(/^\d+(\.\d)?%$/);

  // The Overview starts with the game that was winning and not won (D-525). Played on with the
  // engine's own moves, it is won back.
  await openPage(page, 'Home');
  await main.getByRole('button', { name: 'Play it out' }).click();
  const winBack = main.getByTestId('win-back');
  const move = main.getByLabel(/type a move/i);
  await expect(async () => {
    const phase = await winBack.getAttribute('data-phase');
    if (phase === 'yours') {
      await move.fill((await winBack.getAttribute('data-best'))!);
      await move.press('Enter');
    }
    expect(phase).toBe('done');
  }).toPass({ timeout: 60_000, intervals: [200] });
  await expect(main.getByTestId('win-done')).toContainText('Without a single slip.');

  // One a day: the Overview now points to training.
  await openPage(page, 'Home');
  await expect(main.getByTestId('next-step')).toContainText('Start training');
  // It shows one of the player's own positions, and training starts with exactly that one.
  const shown = main.getByTestId('next-step').getByRole('link', { name: /Start training with/ });
  await expect(shown.locator('piece').first()).toBeVisible();
  const id = new URLSearchParams((await shown.getAttribute('href'))!.split('?')[1]).get('first')!;
  await main.getByRole('button', { name: 'Start training' }).click();
  await expect(page).toHaveURL(new RegExp(`first=${encodeURIComponent(id)}`));
  await expect(main.getByTestId('puzzle')).toBeVisible();

  // Mistakes page: pick the most costly mistake, read why, and step through the lines.
  await openPage(page, 'Mistakes');
  await main.locator('tbody .row-button').first().click();
  const detail = main.getByTestId('mistake-detail');
  await expect(detail.getByText(/dropped your winning chance|let it slip/)).toBeVisible();
  await expect(detail.getByText(/was better/)).toBeVisible();
  await detail.getByRole('button', { name: 'Next move' }).click();
  await expect(detail.locator('.move.current')).toHaveCount(1);
  await detail.getByRole('button', { name: 'Back to the original position' }).click();
  await expect(detail.locator('.move.current')).toHaveCount(0);
  // The live engine: an eval bar beside the board and the best line in chess notation.
  await expect(detail.getByTestId('engine-score')).toHaveText(/^(\+|-)?(\d+\.\d|#\d+|-#\d+)$/, {
    timeout: 30_000,
  });
  await expect(detail.getByTestId('engine-pv')).toHaveText(/^\d+\.(\.\.)? [KQRBNa-h]/);
  await expect(detail.getByRole('meter', { name: /Evaluation bar/ })).toBeVisible();

  // Game review: the whole game is analyzed first, then opens at the mistake.
  await detail.getByRole('link', { name: 'Review the whole game' }).click();
  const review = main.getByTestId('review');
  const status = review.getByTestId('move-status');
  await expect(status).toContainText(/\d+\.(\.\.)? \S+ (is|misses)/, { timeout: 120_000 });
  await review.getByRole('button', { name: 'Next move' }).click();
  await expect(review.locator('.review-moves .move.current')).toHaveCount(1);
  await page.keyboard.press('ArrowLeft');
  await expect(review.getByTestId('eval-bar')).toBeVisible();

  // The summary: accuracy and counts for both players, the graph and key moments.
  await review.getByRole('link', { name: 'Summary' }).click();
  await expect(review.getByTestId('review-summary')).toContainText('Accuracy');
  await expect(review.getByTestId('review-summary')).toContainText('Brilliant');
  await review.getByTestId('eval-graph').click();
  await expect(status).toContainText(/\d+\.(\.\.)? \S+ (is|misses)/);

  // The analysis board is separate: a free board with the live engine.
  await review.getByRole('link', { name: 'Analyze this position' }).click();
  const analysis = main.getByTestId('analysis');
  await expect(analysis.getByTestId('engine-score')).toBeVisible({ timeout: 30_000 });
  await analysis.getByRole('button', { name: 'Flip board' }).click();
  await openPage(page, 'Mistakes');

  await main.getByRole('group', { name: 'Kind' }).getByRole('button', { name: 'Blunders' }).click();
  await expect(page).toHaveURL(/type=blunder/);
  await main.getByRole('button', { name: /^Practice these \d+$/ }).click();
  await expect(main.getByText(/^Practicing blunders: \d+ puzzles?\./)).toBeVisible();

  // Mistakes were found and turned into puzzles.
  await openPage(page, 'Puzzles');
  // Wait until the filtered page is gone, or the old board could be read and then replaced.
  await expect(page).toHaveURL(/#\/puzzles$/);
  await expect(main.getByText(/^Practicing/)).toHaveCount(0);
  await expect(main.getByText(/^Puzzle 1 of \d+$/)).toBeVisible();
  await expect(main.locator('cg-board')).toBeVisible();

  // Solve it: the puzzle element carries the current position and the engine's best move.
  // Play it with two clicks (chessground accepts click-click). A puzzle from a winning
  // position goes on until its idea is played out, the opponent answering in between.
  const puzzle = main.getByTestId('puzzle');
  const clickMove = async (fen: string, uci: string) => {
    const board = main.locator('cg-board');
    const blackView = fen.split(' ')[1] === 'b';
    for (const sq of [uci.slice(0, 2), uci.slice(2, 4)]) {
      // Measured before each click, in case anything above the board moved.
      await board.scrollIntoViewIfNeeded();
      const box = (await board.boundingBox())!;
      const file = sq.charCodeAt(0) - 97;
      const rank = Number(sq[1]) - 1;
      const col = blackView ? 7 - file : file;
      const row = blackView ? rank : 7 - rank;
      const size = box.width / 8;
      await page.mouse.click(box.x + (col + 0.5) * size, box.y + (row + 0.5) * size);
    }
  };
  for (let move = 0; move < 8; move++) {
    await expect(puzzle).toHaveAttribute('data-status', 'solving');
    const fen = (await puzzle.getAttribute('data-fen'))!;
    await clickMove(fen, (await puzzle.getAttribute('data-best'))!);
    // Wait until the puzzle is over, or the engine has replied and it's our move again
    // in a new position. Checking only "not checking" would race with React's re-render.
    await expect
      .poll(
        async () => {
          const status = await puzzle.getAttribute('data-status');
          if (status === 'solved' || status === 'failed') return status;
          const moved = (await puzzle.getAttribute('data-fen')) !== fen;
          return status === 'solving' && moved ? 'next' : 'waiting';
        },
        { timeout: 30_000 },
      )
      .not.toBe('waiting');
    if ((await puzzle.getAttribute('data-status')) !== 'solving') break;
  }
  // The success moment: on the board, and in words that name the game move (D-171).
  await expect(main.getByTestId('board-cheer')).toBeVisible();
  // Any key means "I'm reading this", so auto-next waits (D-221).
  await page.keyboard.press('Shift');
  const solved = main.getByTestId('puzzle-solved');
  await expect(solved.locator('.status-title')).toHaveText(/You found|Checkmate!/);
  await expect(puzzle).toContainText(/In the game you played .+ This time you got it right\./);
  await expect(main.getByTestId('rating-change')).toContainText('+');
  await expect(main.getByTestId('theme-picker')).toBeVisible();

  // Gamification: the solve earned XP (doubled on a first try), and today's goal moved.
  await expect(main.getByTestId('xp-gain')).toHaveText(/^\+\d+ XP$/);
  await expect(page.getByTestId('progress-chip')).toContainText('1/5 today');
  await openPage(page, 'Progress');
  await main.getByRole('link', { name: 'Practice', exact: true }).click();
  await expect(main.getByTestId('today')).toHaveText('1 / 5');
  await expect(main.getByText('First step')).toBeVisible();

  // Every view is honest about sample size: 4 games are not enough for a comparison.
  await main.getByRole('link', { name: 'Trends' }).click();
  await expect(main.getByTestId('improvement')).toContainText('A comparison starts at 20 games');
  await main.getByRole('link', { name: 'Tutor' }).click();
  await expect(main.getByTestId('peers')).toContainText('It needs 20 analyzed');
  await main.getByRole('link', { name: 'Insights' }).click();
  await main.getByRole('button', { name: 'Do I err more when low on time?' }).click();
  await expect(main.getByRole('heading', { name: /^Errors per 100 moves by/ })).toBeVisible();
  await expect(main.getByTestId('finding')).toContainText('Too few games');

  // The opening report lists the openings; one click shows its details and links.
  await openPage(page, 'Openings');
  await main.getByRole('link', { name: 'All openings' }).click();
  await main.getByTestId('openings').getByRole('button').first().click();
  await expect(main.getByTestId('opening-detail')).toContainText(/games?: \d+ won/);
  // The explorer: follow the most played first move; the path shows it.
  await main.getByRole('link', { name: 'Explorer', exact: true }).click();
  const explorer = main.getByTestId('explorer');
  await expect(explorer).toBeVisible();
  if (!(await explorer.getByTestId('explorer-moves').count()))
    await main.getByLabel('Playing as').selectOption('black');
  await explorer.getByTestId('explorer-moves').getByRole('button').first().click();
  await expect(explorer.getByTestId('explorer-path')).toContainText('1.');

  // A training session: start one, end it, and get a summary with a suggestion.
  await openPage(page, 'Puzzles');
  await main.getByText('More ways to train').click();
  await main.getByRole('button', { name: /^Blunder recovery/ }).click();
  await expect(main.getByTestId('session-banner')).toContainText('Blunder recovery');
  await main.getByRole('button', { name: 'End session' }).click();
  await expect(main.getByTestId('session-summary')).toContainText('Blunder recovery: done');

  // Settings: sign up, which also sends the games and mistakes to the API.
  await openPage(page, 'Settings');
  await main.getByRole('button', { name: 'New here? Create an account' }).click();
  await main.getByLabel('Email').fill('e2e@example.com');
  await main.getByLabel(/^Password/).fill('correct horse battery');
  await main.getByRole('button', { name: 'Create account' }).click();
  await expect(main.getByText('Account created. Saved 4 games to your account.')).toBeVisible();
  await expect(main.getByText(/Logged in as/)).toContainText('e2e@example.com');
  // The queue is empty and the header says so.
  await expect(main.getByTestId('sync-details')).toContainText('Everything is synced.');
  await expect(page.getByTestId('sync-chip')).toHaveText('Synced');
});
