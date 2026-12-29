import { expect, test, type Page } from '@playwright/test';
import { openPage } from './nav';

// Puzzle feedback (D-081 to D-084): a wrong move gets a reason, the game move is never
// right, the finished puzzle is explained on its own board, and a puzzle just practiced
// doesn't count as a review.

/** The mistake behind the puzzle on screen, read from the browser's database. */
function mistakeAt(page: Page, fen: string) {
  return page.evaluate(
    (f) =>
      new Promise<{ id: string; playedUci: string; playedSan: string }>((resolve, reject) => {
        const open = indexedDB.open('movetrace');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction('mistakes').objectStore('mistakes').getAll();
          all.onsuccess = () => {
            open.result.close();
            resolve(all.result.find((m) => m.fenBefore === f));
          };
        };
      }),
    fen,
  );
}

test('a puzzle says why a move is wrong and explains itself at the end', async ({ page }) => {
  await page.goto('/');
  const main = page.getByRole('main');
  await main.getByTestId('try-sample').click();
  await expect(main.getByTestId('games-line')).toContainText('all analyzed', { timeout: 240_000 });
  await openPage(page, 'Puzzles');
  // Not all 8 serious mistakes are puzzles: the ones with many good moves are left out (D-550).
  await expect(main.getByTestId('sessions')).toContainText(/\d+ new puzzles/);
  const total = Number(
    /(\d+) new puzzles/.exec((await main.getByTestId('sessions').textContent()) ?? '')?.[1],
  );
  expect(total).toBeGreaterThanOrEqual(3);
  expect(total).toBeLessThan(8);

  const puzzle = main.getByTestId('puzzle');
  await expect(puzzle).toHaveAttribute('data-status', 'solving');
  const fen = (await puzzle.getAttribute('data-fen'))!;
  const m = await mistakeAt(page, fen);
  const input = puzzle.getByPlaceholder('e4 or Nf3');

  // The game move: refused, named, and answered. The solution stays hidden.
  await input.fill(m.playedUci);
  await input.press('Enter');
  await expect(main.getByTestId('try-again')).toContainText(`${m.playedSan} isn't it`, {
    timeout: 30_000,
  });
  const reasons = main.getByTestId('reasons');
  await expect(reasons).toContainText(`${m.playedSan} is the move you played in the game.`);
  await expect(reasons).toContainText(/best answer is|for the third time/);
  await expect(main.getByTestId('puzzle-explanation')).toHaveCount(0);

  // The same move again fails the puzzle; now everything is explained.
  await input.fill(m.playedUci);
  await input.press('Enter');
  await expect(main.getByTestId('puzzle-failed')).toBeVisible({ timeout: 30_000 });
  await expect(main.getByTestId('schedule')).toContainText('again tomorrow');
  const why = main.getByTestId('puzzle-explanation');
  await expect(why).toContainText(/was better/);

  // A move of the line shows on the puzzle's board; Enter on it doesn't skip the puzzle.
  const first = why
    .getByRole('list', { name: /^The better line/ })
    .getByRole('button')
    .first();
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(first).toHaveAttribute('aria-current', 'step');
  await expect(puzzle).toHaveAttribute('data-fen', fen);
  await why.getByRole('button', { name: 'Back to the puzzle' }).click();
  await expect(first).not.toHaveAttribute('aria-current', 'step');

  // The line can be played (D-380): a wrong move goes back, the right ones go through it.
  await why.getByTestId('play-line').click();
  const line = main.getByTestId('line-panel');
  await expect(line).toHaveAttribute('data-status', 'find');
  await input.fill(m.playedUci);
  await input.press('Enter');
  await expect(line).toHaveAttribute('data-status', 'wrong');
  // Typing in the box, also with Enter, stays on this puzzle.
  for (let i = 0; i < 8 && (await line.getAttribute('data-status')) !== 'done'; i++) {
    await expect(input.or(main.getByTestId('line-again'))).toBeVisible();
    if (await main.getByTestId('line-again').count()) break;
    await input.fill((await line.getAttribute('data-next'))!);
    await input.press('Enter');
  }
  await expect(line).toHaveAttribute('data-status', 'done');
  await expect(puzzle).toHaveAttribute('data-fen', fen);
  await main.getByTestId('line-stop').click();
  await expect(why).toBeVisible();

  // N goes on, and the explanation goes away.
  await page.keyboard.press('n');
  await expect(puzzle).not.toHaveAttribute('data-fen', fen);
  await expect(why).toHaveCount(0);

  // Skip: that puzzle goes to the very end, also after a reload (D-220).
  await expect(puzzle).toHaveAttribute('data-status', 'solving');
  const skipped = (await puzzle.getAttribute('data-fen'))!;
  await main.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(puzzle).not.toHaveAttribute('data-fen', skipped);
  await page.reload();
  await expect(puzzle).toHaveAttribute('data-status', 'solving');
  await expect(puzzle).not.toHaveAttribute('data-fen', skipped);
  // The missed one waits until tomorrow, so one less is left.
  await expect(main.getByText(`Puzzle 1 of ${total - 1}`)).toBeVisible();

  // Auto-next: a solved puzzle moves on by itself (D-221).
  const solve = async () => {
    for (let move = 0; move < 8; move++) {
      await expect(puzzle).toHaveAttribute('data-status', /solving|solved/, { timeout: 30_000 });
      if ((await puzzle.getAttribute('data-status')) === 'solved') return;
      const at = (await puzzle.getAttribute('data-fen'))!;
      await input.fill((await puzzle.getAttribute('data-best'))!);
      await input.press('Enter');
      await expect
        .poll(
          async () =>
            (await puzzle.getAttribute('data-status')) === 'solved' ||
            (await puzzle.getAttribute('data-fen')) !== at,
          { timeout: 30_000 },
        )
        .toBe(true);
    }
  };
  await solve();
  await expect(main.getByTestId('auto-next')).toContainText('Next one in a moment');
  await expect(main.getByText(`Puzzle 2 of ${total - 1}`)).toBeVisible();

  // A key press keeps the page where it is.
  await expect(puzzle).toHaveAttribute('data-status', 'solving');
  await solve();
  await page.keyboard.press('Shift');
  const stayed = (await puzzle.getAttribute('data-fen'))!;
  await expect(main.getByTestId('auto-next')).not.toContainText('Next one in a moment');
  await page.waitForTimeout(3500);
  await expect(puzzle).toHaveAttribute('data-status', 'solved');
  await expect(puzzle).toHaveAttribute('data-fen', stayed);
});
