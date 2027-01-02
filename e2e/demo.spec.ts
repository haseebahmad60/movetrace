import { expect, test } from '@playwright/test';
import { openPage } from './nav';

// What a visitor sees who has no games here (D-570).
test('the demo opens in Deja vu with a repeated mistake, and leaves without a trace', async ({
  page,
}) => {
  await page.goto('/');
  const main = page.getByRole('main');
  await main.getByTestId('try-sample').click();
  await expect(page).toHaveURL(/#\/dejavu/, { timeout: 30_000 });
  const spot = main.getByTestId('spot');
  await expect(spot).toBeVisible({ timeout: 30_000 });
  // The first entry is a mistake that comes back, not a position that was only seen twice.
  const again = /went wrong in (\d+)/i.exec((await main.innerText()).replace(/\s+/g, ' '));
  expect(Number(again?.[1])).toBeGreaterThanOrEqual(5);

  // Later in the game the same position hardly comes back, but the same tactic does (D-659).
  await main.getByRole('button', { name: 'Tactics', exact: true }).click();
  const kind = main.getByTestId('kind');
  await expect(kind.getByTestId('kind-summary')).toContainText(
    /went wrong in \d+ of your 150 analyzed games, from move 9 on/,
  );
  await expect(kind.getByTestId('kind-switch')).toContainText('1 of');
  const why = await kind.getByTestId('kind-why').innerText();
  await kind.getByRole('button', { name: 'Next position' }).click();
  await expect(kind.getByTestId('kind-why')).not.toHaveText(why);
  await main.getByRole('button', { name: 'Practice these as puzzles' }).click();
  await expect(page).toHaveURL(/motif=\w+&from=9/);
  await expect(main.getByTestId('puzzle')).toHaveAttribute('data-status', 'solving');

  // The header says whose games these are, on every page.
  const chip = page.getByTestId('demo-chip');
  await expect(chip).toContainText('Import yours');
  await openPage(page, 'Games');
  await expect(main.getByTestId('games-line')).toHaveText('150 games, all analyzed.');

  // A puzzle says which game it is from before the first move (D-574).
  await openPage(page, 'Puzzles');
  await expect(main.getByTestId('puzzle')).toHaveAttribute('data-status', 'solving');
  await expect(main.getByTestId('puzzle-origin')).toContainText('Opponent');

  // Your own games: the import page explains, and Settings removes the demo.
  await chip.click();
  await expect(main.getByLabel('Chess.com username')).toBeVisible();
  await expect(chip).toHaveCount(0);
});

test('More opens with a click, and closes with Escape and a click elsewhere (D-572)', async ({
  page,
}) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Pages' });
  const more = nav.getByRole('button', { name: 'More' });
  const mistakes = nav.getByRole('link', { name: /^Mistakes/ });
  await expect(mistakes).toBeHidden();
  await more.click();
  await expect(mistakes).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(mistakes).toBeHidden();
  await expect(more).toBeFocused();
  await more.click();
  await page.getByRole('heading', { level: 1 }).click();
  await expect(mistakes).toBeHidden();
  // With the keyboard alone.
  await more.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(mistakes).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/mistakes/);
  await expect(more).toHaveClass(/here/);
});
