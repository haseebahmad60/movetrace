import { expect, test, type Page } from '@playwright/test';

/** A picture for the notes, once everything stands still. */
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}

// Brilliant moves (D-645, D-646): the demo games were analyzed without looking for them, so
// the Games page does that now, with the real engine.
test('games with a brilliant move get a mark, a filter and a total', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  const main = page.getByRole('main');
  await main.getByTestId('try-sample').click();
  await expect(page).toHaveURL(/#\/dejavu/, { timeout: 30_000 });
  await page.goto('/#/games');
  await main.getByTestId('game-filters').getByLabel('Analysis').selectOption('brilliant');
  await expect(page).toHaveURL(/analyzed=brilliant/);
  const marks = main.locator('.games-table .brilliant');
  await expect(marks.first()).toBeVisible({ timeout: 120_000 });
  await expect(main.getByText('Looking for brilliant moves')).toHaveCount(0, { timeout: 120_000 });
  // Every game that is left has a mark.
  const rows = main.locator('.games-table tbody tr');
  const games = await rows.count();
  expect(games).toBeLessThan(40);
  await expect(rows.filter({ has: page.locator('.brilliant') })).toHaveCount(games);
  await shot(page, 'games-laptop');

  await page.goto('/#/progress?view=insights');
  const total = main.getByTestId('brilliant-total');
  await expect(total).toContainText(/\d+ brilliant moves? by you and \d+ by your opponents/);
  await shot(page, 'insights-laptop');
  await page.setViewportSize({ width: 393, height: 830 });
  await shot(page, 'insights-phone');
  await total.getByRole('link', { name: 'Show the games' }).click();
  await expect(rows).toHaveCount(games);
  const sideways = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  expect(await sideways()).toBe(0);
  await marks.first().scrollIntoViewIfNeeded();
  await shot(page, 'games-phone');

  // The mark opens the review at that move, and the review agrees.
  await page.setViewportSize({ width: 1366, height: 768 });
  await marks.first().click();
  await expect(main.getByTestId('move-status')).toContainText('is brilliant', { timeout: 60_000 });
  await shot(page, 'review-laptop');
  expect(errors).toEqual([]);
});
