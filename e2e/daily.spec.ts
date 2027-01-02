import { expect, test, type Page } from '@playwright/test';
import { openPage } from './nav';

// The daily review is as long as the daily goal, and its end says how the goal stands (D-623).

const main = (page: Page) => page.getByRole('main');
const puzzle = (page: Page) => main(page).getByTestId('puzzle');

/** Plays the engine's moves until the puzzle on the board is solved. */
async function solve(page: Page) {
  const place = async () =>
    `${await puzzle(page).getAttribute('data-status')} ${await puzzle(page).getAttribute('data-fen')}`;
  let last = '';
  for (;;) {
    await expect.poll(place, { timeout: 30_000 }).toMatch(/^(solving|solved)/);
    await expect.poll(place, { timeout: 30_000 }).not.toBe(last);
    last = await place();
    if (last.startsWith('solved')) return;
    if (!last.startsWith('solving')) continue;
    const input = main(page).getByLabel(/type a move/i);
    await input.fill((await puzzle(page).getAttribute('data-best'))!);
    await input.press('Enter');
  }
}

test('the daily puzzles end at the daily goal', async ({ page }) => {
  // Off, so a solved puzzle stays on the page until the test goes on.
  await page.addInitScript(() => localStorage.setItem('movetrace:auto-next', 'off'));
  await page.goto('/');
  await main(page).getByTestId('try-sample').click();
  await expect(main(page).getByTestId('spot')).toBeVisible({ timeout: 30_000 });
  await page.goto('/#/settings?section=training');
  const goals = main(page).getByRole('group', { name: 'Puzzles a day' });
  await goals.getByText('3', { exact: true }).click();
  await expect(page.getByTestId('progress-chip')).toContainText('0/3 today');

  // The open queue has no end that means anything, so it doesn't count down to one.
  await openPage(page, 'Puzzles');
  await expect(main(page).getByText('Puzzle 1', { exact: true })).toBeVisible();
  const daily = main(page)
    .getByTestId('sessions')
    .getByRole('button', { name: /^Daily puzzles/ });
  await expect(daily).toContainText('3 puzzles');
  await daily.click();
  await expect(main(page).getByText('Puzzle 1 of 3', { exact: true })).toBeVisible();
  await solve(page);
  await main(page).getByRole('button', { name: 'Next puzzle' }).click();
  await solve(page);
  await main(page).getByRole('button', { name: 'Next puzzle' }).click();
  await main(page).getByRole('button', { name: 'Show the answer' }).click();
  await main(page).getByRole('button', { name: 'Finish the session' }).click();

  const end = main(page).getByTestId('session-summary');
  await expect(end).toContainText('Daily puzzles: done');
  await expect(end).toContainText('You solved 2 of 3 puzzles');
  await expect(end).toContainText('1 more puzzle solved and you meet your goal for today.');
  await end.getByRole('button', { name: 'Keep going' }).click();
  await expect(main(page).getByText('Puzzle 1 of 1', { exact: true })).toBeVisible();
  await solve(page);
  await main(page).getByRole('button', { name: 'Finish the session' }).click();
  await expect(end).toContainText('You met your goal for today: 3 puzzles solved.');
  await expect(end.getByRole('button', { name: 'Keep going' })).toHaveCount(0);
  await expect(end).toContainText('Next:');
});
