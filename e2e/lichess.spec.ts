import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type * as ChessJs from '../apps/web/node_modules/chess.js';
import { expect, test, type Page } from '@playwright/test';
import { expectDrawing } from './draw';

// chess.js is a dependency of the web app, not of the root folder.
const { Chess } = createRequire(new URL('../apps/web/package.json', import.meta.url))(
  'chess.js',
) as typeof ChessJs;

// Puzzles from Lichess for weak spots (D-300 to D-302), with the files the app ships.

const main = (page: Page) => page.getByRole('main');
const board = (page: Page) => main(page).getByTestId('practice');

async function play(page: Page, uci: string) {
  const input = main(page).getByPlaceholder('e4 or Nf3');
  await input.fill(uci);
  await input.press('Enter');
}

/** A legal move that is neither the answer nor a checkmate. */
function wrongMove(fen: string, best: string): string {
  const moves = new Chess(fen).moves({ verbose: true });
  return moves.find((m) => m.lan !== best && !m.san.includes('#'))!.lan;
}

/** Plays the answers until the puzzle is over. */
async function solve(page: Page) {
  const step = async () => {
    const at = await board(page).getAttribute('data-status');
    return at === 'solved' ? at : at === 'solving' && (await board(page).getAttribute('data-fen'));
  };
  let last: unknown = false;
  for (;;) {
    await expect.poll(async () => ![false, last].includes(await step())).toBe(true);
    last = await step();
    if (last === 'solved') return;
    await play(page, (await board(page).getAttribute('data-best'))!);
  }
}

// Off, so a solved puzzle stays on the page until the test goes on.
test.beforeEach(({ page }) =>
  page.addInitScript(() => localStorage.setItem('movetrace:auto-next', 'off')),
);

test('one press of N opens the next puzzle, also while it counts down', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('movetrace:auto-next', 'on'));
  await page.goto('/#/puzzles?lichess=fork');
  for (const key of ['n', 'Enter']) {
    await solve(page);
    await expect(main(page).getByTestId('auto-next')).toContainText('Next one in a moment');
    const id = await board(page).getAttribute('data-id');
    await page.keyboard.press(key);
    // By itself it takes three seconds.
    await expect(board(page)).not.toHaveAttribute('data-id', id!, { timeout: 1_500 });
  }
});

test('solve, miss and skip Lichess puzzles of a theme', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/#/puzzles?lichess=fork');
  await solve(page);
  await expect(main(page).getByTestId('puzzle-solved')).toBeVisible();
  await expect(main(page)).toContainText('measured on Lichess');

  // Show the answer: not solved, with the move named and the solution to step through.
  const id = await board(page).getAttribute('data-id');
  await main(page).getByRole('button', { name: 'Next puzzle' }).click();
  await expect(board(page)).not.toHaveAttribute('data-id', id!);
  await expect(board(page)).toHaveAttribute('data-status', 'solving');
  await main(page).getByRole('button', { name: 'Show the answer' }).click();
  await expect(main(page).getByTestId('puzzle-failed')).toContainText('The move was');
  await main(page)
    .getByRole('list', { name: /The solution/ })
    .getByRole('button')
    .first()
    .click();

  // Play the solution on the board (D-380): your moves, with the answers in between.
  await main(page).getByTestId('play-line').click();
  const line = main(page).getByTestId('line-panel');
  for (let i = 0; i < 8; i++) {
    await expect(line).toHaveAttribute('data-status', /find|done/);
    if ((await line.getAttribute('data-status')) === 'done') break;
    await play(page, (await line.getAttribute('data-next'))!);
  }
  await expect(line).toContainText('That is the whole line');
  await main(page).getByTestId('line-stop').click();

  // A skipped puzzle does not count.
  await main(page).getByRole('button', { name: 'Next puzzle' }).click();
  await main(page).getByRole('button', { name: 'Skip' }).click();
  await expect(main(page)).toContainText('Puzzle 3 of 10');
  expect(errors).toEqual([]);
});

test('a wrong move gets a reason and one more chance', async ({ page }) => {
  await page.goto('/#/puzzles?lichess=hanging_piece');
  await expect(board(page)).toHaveAttribute('data-status', 'solving');
  await expectDrawing(page);
  const id = (await board(page).getAttribute('data-id'))!;
  const files = ['1200', '1400', '1600'].map((b) =>
    readFileSync(`apps/web/public/lichess-puzzles/hanging_piece-${b}.csv`, 'utf8'),
  );
  expect(files.join('\n')).toContain(`${id},`);
  const best = (await board(page).getAttribute('data-best'))!;
  await play(page, wrongMove((await board(page).getAttribute('data-fen'))!, best));
  await expect(main(page).getByTestId('try-again')).toContainText(/Try again|playable/, {
    timeout: 60_000,
  });
  await expect(board(page)).toHaveAttribute('data-best', best);
  await solve(page);
  await expect(main(page).getByTestId('puzzle-solved')).toContainText(/help|found/);
});

test('without internet the page says so, and tries again', async ({ page }) => {
  await page.route('**/lichess-puzzles/**', (r) => r.abort());
  await page.goto('/#/puzzles?lichess=pin');
  await expect(main(page).getByTestId('practice-empty')).toContainText('internet');
  await page.unroute('**/lichess-puzzles/**');
  await main(page).getByRole('button', { name: 'Try again' }).click();
  await expect(board(page)).toHaveAttribute('data-status', 'solving');
});
