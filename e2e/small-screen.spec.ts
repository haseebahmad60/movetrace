import { expect, test, type Locator, type Page } from '@playwright/test';
import { givePhoneBack, pressBack } from './back';
import { openPage } from './nav';

// A phone (D-624, D-625): what you came for is on the first screen, on its side it shows the
// whole board with the buttons beside it, and Back closes what is open before it leaves a page.

test.use({ viewport: { width: 393, height: 780 }, hasTouch: true, isMobile: true });

const main = (page: Page) => page.getByRole('main');

async function sampleGames(page: Page) {
  await page.goto('/');
  await main(page).getByTestId('try-sample').click();
  await expect(main(page).getByTestId('spot')).toBeVisible({ timeout: 30_000 });
}

/** Where something is in the window: also below its edge. */
async function place(part: Locator) {
  const { x, y, width, height } = (await part.boundingBox())!;
  return { left: x, top: y, right: x + width, bottom: y + height, width };
}

test('on its side, the whole board and the buttons beside it', async ({ page }) => {
  await sampleGames(page);
  for (const size of [
    { width: 830, height: 370 },
    { width: 667, height: 375 },
    { width: 997, height: 430 },
  ]) {
    await page.setViewportSize(size);
    await page.goto('/#/puzzles');
    await page.reload();
    const board = main(page).locator('.stage-board .board-wrap');
    const answer = main(page).getByRole('button', { name: 'Show the answer' });
    await expect(answer).toBeEnabled();
    const whole = async () => {
      const at = await place(board);
      expect(at.top).toBeGreaterThanOrEqual(0);
      expect(at.bottom).toBeLessThanOrEqual(size.height);
      expect(at.width).toBeGreaterThan(280);
      return at;
    };
    const at = await whole();
    const button = await place(answer);
    expect(button.left).toBeGreaterThanOrEqual(at.right);
    expect(button.bottom).toBeLessThanOrEqual(size.height);
    // The menu is in the row at the top. At the bottom it would take the height.
    expect((await place(page.locator('.nav-main'))).top).toBeLessThan(40);

    // The board stays while you read on beside it.
    await answer.click();
    await expect(main(page).getByRole('button', { name: 'Next puzzle' })).toBeVisible();
    await page.mouse.wheel(0, 300);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(50);
    await whole();
  }
});

test('upright, the reasons and the first games are on the first screen', async ({ page }) => {
  await sampleGames(page);
  await openPage(page, 'Games');
  const filters = await place(main(page).getByTestId('game-filters'));
  expect(filters.bottom - filters.top).toBeLessThan(60);
  // One row that is pushed sideways. The page itself doesn't move that way.
  await main(page).getByPlaceholder('Opponent').scrollIntoViewIfNeeded();
  await expect(main(page).getByPlaceholder('Opponent')).toBeInViewport({ ratio: 1 });
  await main(page).getByLabel('Result').selectOption('loss');
  await expect(main(page).getByRole('button', { name: 'Show all games' })).toBeInViewport({
    ratio: 0.95,
  });
  expect(
    await page.evaluate(() => {
      const { scrollWidth, clientWidth } = document.documentElement;
      return scrollWidth - clientWidth;
    }),
  ).toBe(0);
  await expect(main(page).locator('.games-table tbody tr').first()).toBeInViewport({ ratio: 1 });

  // In the review, what is said about a move comes before the tools.
  await main(page)
    .getByRole('link', { name: /^Review the game/ })
    .first()
    .click();
  await main(page)
    .getByRole('button', { name: /^Learn from your/ })
    .click();
  // A finger moves the pieces, so the box for typed moves waits behind a word.
  const box = main(page).getByLabel('Type a move');
  await expect(box).toHaveCount(0);
  await main(page).getByRole('button', { name: 'Type a move' }).click();
  await expect(box).toBeFocused();
  await main(page).getByRole('button', { name: 'Show the answer' }).click();
  const why = main(page).locator('.why li').first();
  await expect(why).toBeInViewport();
  expect((await place(why)).top).toBeLessThan(
    (await place(main(page).getByTestId('deep-scan'))).top,
  );
});

test('Back closes what is open and stays on the page', async ({ page }) => {
  await givePhoneBack(page);
  await sampleGames(page);
  const more = page.getByRole('button', { name: 'More' });
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  expect(await pressBack(page)).toBe(true);
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  expect(await pressBack(page)).toBe(false);

  // Out of a drill to its position.
  await main(page).getByTestId('drill-start').click();
  await expect(main(page).getByTestId('drill')).toBeVisible();
  expect(await pressBack(page)).toBe(true);
  await expect(main(page).getByTestId('spot')).toBeVisible();
  expect(await pressBack(page)).toBe(false);
  await expect(page).toHaveURL(/#\/dejavu/);
});
