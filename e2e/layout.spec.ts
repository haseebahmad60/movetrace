import { expect, test, type Page } from '@playwright/test';
import { expectDrawing } from './draw';
import { openPage } from './nav';

// The live-test fixes (Dec 20): sample games without a Chess.com username, boards that fit
// a laptop window, no sideways scrolling, and typed moves for keyboard users.

async function sideways(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

/** The board is in the middle of the window, fits its height, and uses most of it (D-140). */
async function expectBigCenteredBoard(page: Page) {
  const { width, height } = page.viewportSize()!;
  const box = (await page.locator('.board-stage .board-wrap').boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThanOrEqual(10);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
  expect(box.width).toBeGreaterThan(height * 0.8);
}

test('sample games, boards that fit and can be drawn on, no sideways scroll, typed moves', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/');
  const main = page.getByRole('main');
  await main.getByTestId('try-sample').click();
  await expect(main.getByTestId('games-line')).toContainText('all analyzed', { timeout: 240_000 });

  // A mistake opens on a big board, with the other mistakes beside it. Back closes it.
  await openPage(page, 'Mistakes');
  await main.locator('tbody .row-button').first().click();
  const detail = main.getByTestId('mistake-detail');
  await expect(detail.locator('piece').first()).toBeVisible();
  await expectBigCenteredBoard(page);
  await expectDrawing(page);
  // The arrow keys work at once: the first move of the line is on the board.
  await page.keyboard.press('ArrowRight');
  await expect(detail.getByRole('button', { name: 'Previous move' })).toBeEnabled();
  await detail.getByRole('list', { name: 'Your mistakes' }).getByRole('button').nth(1).click();
  await expect(detail.getByText(/^2 of/)).toBeVisible();
  await page.goBack();
  await page.goBack();
  await expect(main.locator('tbody .row-button').first()).toBeVisible();

  // The review board and the player strip under it fit in a laptop window.
  await main.locator('tbody .row-button').first().click();
  await main.getByRole('link', { name: 'Review the whole game' }).click();
  await expect(main.getByTestId('arrow-key')).toBeVisible({ timeout: 120_000 });
  const strip = main.locator('.board-stage .player-strip').last();
  const box = (await strip.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(650);
  await expectBigCenteredBoard(page);
  await expectDrawing(page);

  // So is the analysis board, and the opening explorer's.
  await main.getByRole('link', { name: 'Analyze this position' }).click();
  await expect(main.getByTestId('analysis').locator('piece').first()).toBeVisible();
  await expectBigCenteredBoard(page);
  await expectDrawing(page);
  await page.goto('/#/openings?view=explorer');
  await expect(main.getByTestId('explorer').locator('piece').first()).toBeVisible();
  await expectBigCenteredBoard(page);
  await expectDrawing(page);

  // And the puzzle's.
  await openPage(page, 'Puzzles');
  await expect(main.getByTestId('puzzle')).toHaveAttribute('data-status', 'solving');
  await expectBigCenteredBoard(page);
  await expectDrawing(page);

  // On a phone, no page scrolls sideways; tables scroll in their own box.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const name of ['All games', 'Mistakes', 'Openings', 'Progress', 'Puzzles']) {
    await openPage(page, name);
    await page.waitForTimeout(500);
    expect(await sideways(page), name).toBe(0);
  }

  // The puzzle says what to find above the board, and a move can be typed.
  const puzzle = main.getByTestId('puzzle');
  await expect(puzzle).toHaveAttribute('data-status', 'solving');
  const prompt = (await main.locator('.board-status').boundingBox())!;
  const board = (await puzzle.locator('.board-wrap').boundingBox())!;
  expect(prompt.y).toBeLessThan(board.y);
  // The buttons are right under the board, on the screen without scrolling.
  await expect(main.getByTestId('hint')).toBeInViewport({ ratio: 1 });
  const input = puzzle.getByPlaceholder('e4 or Nf3');
  await input.fill('Ka1a1');
  await input.press('Enter');
  await expect(puzzle.getByRole('alert')).toContainText('not a legal move');
  await input.fill((await puzzle.getAttribute('data-best'))!.slice(0, 4));
  await input.press('Enter');
  await expect(puzzle).not.toHaveAttribute('data-status', 'solving');
});
