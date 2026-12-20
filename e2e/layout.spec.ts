import { expect, test, type Page } from '@playwright/test';

// The live-test fixes (Dec 20): sample games without a Chess.com username, boards that fit
// a laptop window, no sideways scrolling, and typed moves for keyboard users.

async function sideways(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

test('sample games, boards that fit, no sideways scroll, typed moves', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/');
  const main = page.getByRole('main');
  await main.getByTestId('try-sample').click();
  await expect(main.getByText(/All \d+ games are analyzed\./)).toBeVisible({ timeout: 240_000 });

  // The review board and the player strip under it fit in a laptop window.
  await page.getByRole('navigation').getByRole('button', { name: 'Mistakes' }).click();
  await main.locator('tbody .row-button').first().click();
  await main.getByRole('link', { name: 'Review the whole game' }).click();
  await expect(main.getByTestId('arrow-key')).toBeVisible({ timeout: 120_000 });
  const strip = main.locator('.review-board-col .player-strip').last();
  const box = (await strip.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(650);

  // On a phone, no page scrolls sideways; tables scroll in their own box.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const name of ['Games', 'Mistakes', 'Openings', 'Progress', 'Puzzles']) {
    await page.getByRole('button', { name: 'Menu' }).click();
    await page
      .getByRole('navigation')
      .getByRole('button', { name: new RegExp(name) })
      .click();
    await page.waitForTimeout(500);
    expect(await sideways(page), name).toBe(0);
  }

  // The puzzle says what to find above the board, and a move can be typed.
  const puzzle = main.getByTestId('puzzle');
  await expect(puzzle).toHaveAttribute('data-status', 'solving');
  const prompt = (await main.locator('.puzzle-prompt').boundingBox())!;
  const board = (await puzzle.locator('.board-wrap').boundingBox())!;
  expect(prompt.y).toBeLessThan(board.y);
  const input = puzzle.getByPlaceholder('e4 or Nf3');
  await input.fill('Ka1a1');
  await input.press('Enter');
  await expect(puzzle.getByRole('alert')).toContainText('not a legal move');
  await input.fill((await puzzle.getAttribute('data-best'))!.slice(0, 4));
  await input.press('Enter');
  await expect(puzzle).not.toHaveAttribute('data-status', 'solving');
});
