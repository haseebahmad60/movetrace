import { expect, test, type Page } from '@playwright/test';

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
  await expect(main.getByText(/All \d+ games are analyzed\./)).toBeVisible({ timeout: 240_000 });
  await page
    .getByRole('navigation')
    .getByRole('button', { name: /^Puzzles/ })
    .click();
  await expect(main.getByTestId('sessions')).toContainText('7 new puzzles');

  const puzzle = main.getByTestId('puzzle');
  await expect(puzzle).toHaveAttribute('data-status', 'solving');
  const fen = (await puzzle.getAttribute('data-fen'))!;
  const m = await mistakeAt(page, fen);
  const input = puzzle.getByPlaceholder('e4 or Nf3');

  // The game move: refused, named, and answered. The solution stays hidden.
  await input.fill(m.playedUci);
  await input.press('Enter');
  const tryAgain = main.getByTestId('try-again');
  await expect(tryAgain).toContainText(`${m.playedSan} is the move you played in the game.`, {
    timeout: 30_000,
  });
  await expect(tryAgain).toContainText(/best answer is/);
  await expect(main.getByTestId('puzzle-explanation')).toHaveCount(0);

  // The same move again fails the puzzle; now everything is explained.
  await input.fill(m.playedUci);
  await input.press('Enter');
  await expect(main.getByTestId('puzzle-failed')).toBeVisible({ timeout: 30_000 });
  await expect(main.getByTestId('schedule')).toContainText('comes back first');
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

  // N goes on, and the explanation goes away.
  await page.keyboard.press('n');
  await expect(puzzle).not.toHaveAttribute('data-fen', fen);
  await expect(why).toHaveCount(0);
});
