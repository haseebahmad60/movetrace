import { expect, test } from '@playwright/test';

// Game review (D-090 to D-095): the story, key moves, lines on the board, and finding a
// better move for each of your own errors.
test('review a game: story, key moves, engine lines, and learn from your mistakes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  const main = page.getByRole('main');
  await main.getByTestId('try-sample').click();
  await expect(main.getByText(/All \d+ games are analyzed\./)).toBeVisible({ timeout: 240_000 });

  // A loss with several errors by the player, who had Black.
  await page.goto('/#/review?game=chesscom:186351176784');
  const review = main.getByTestId('review');
  await expect(review.getByTestId('review-story')).toContainText('Your most expensive move was', {
    timeout: 120_000,
  });
  await expect(review.getByTestId('review-summary')).toContainText('Middlegame');
  await expect(review.getByTestId('time-graph')).toBeVisible();
  await expect(review).toContainText('English Opening');

  // From key move to key move, until an error with two lines to look at.
  await review.getByTestId('start-review').click();
  const note = review.getByTestId('move-note');
  const lines = review.getByTestId('review-lines');
  for (let i = 0; i < 10 && !(await lines.count()); i++) {
    await review.getByTestId('next-key').click();
  }
  await expect(lines).toBeVisible();
  const title = await note.locator('.move-note-title').textContent();
  // The move list follows: the current move is inside the visible part of the list.
  const inList = await review.locator('.review-moves').evaluate((list) => {
    const box = list.getBoundingClientRect();
    const row = list.querySelector('.current')!.getBoundingClientRect();
    return row.top >= box.top && row.bottom <= box.bottom;
  });
  expect(inList).toBe(true);

  // A line's second move shows on the board, the arrow keys go on, Escape goes back.
  const better = lines.getByRole('list', { name: 'Better was' }).getByRole('button');
  await better.nth(1).click();
  await expect(better.nth(1)).toHaveAttribute('aria-current', 'step');
  await expect(review.locator('.board-wrap')).toHaveAttribute('aria-label', /engine's line/);
  await page.keyboard.press('ArrowRight');
  await expect(better.nth(2)).toHaveAttribute('aria-current', 'step');
  await page.keyboard.press('Escape');
  await expect(better.nth(2)).not.toHaveAttribute('aria-current', 'step');
  await expect(note.locator('.move-note-title')).toHaveText(title!);

  // Learn: the game's own move is refused with a reason, the best move is accepted.
  await review.getByRole('button', { name: '← Summary' }).click();
  await review.getByTestId('start-learn').click();
  const learn = review.getByTestId('learn');
  await expect(learn).toHaveAttribute('data-status', 'find');
  await expect(lines).toHaveCount(0);
  const played = (await learn.locator('.move-note-title strong').textContent())!.split(' ')[1]!;
  const input = learn.getByPlaceholder('e4 or Nf3');
  await input.fill(played);
  await input.press('Enter');
  await expect(learn.getByTestId('learn-wrong')).toContainText('the move you played in the game', {
    timeout: 30_000,
  });
  await input.fill((await learn.getAttribute('data-best'))!);
  await input.press('Enter');
  await expect(learn).toHaveAttribute('data-status', 'solved');
  await expect(lines).toBeVisible();
  await learn.getByTestId('learn-next').click();

  // Skip the rest and read the result.
  const finished = review.getByTestId('learn-finished');
  for (let i = 0; i < 20 && !(await finished.count()); i++) {
    await learn.getByRole('button', { name: 'Skip', exact: true }).click();
  }
  await expect(finished).toContainText('found with help');

  // On a phone nothing runs off the side.
  await page.setViewportSize({ width: 390, height: 844 });
  await finished.getByRole('button', { name: /found with help/ }).click();
  await expect(note).toBeVisible();
  for (const part of ['.review-panel', '.player-strip', '.review-buttons']) {
    const box = (await review.locator(part).first().boundingBox())!;
    expect(box.x + box.width, part).toBeLessThanOrEqual(390);
  }
});
