import { expect, test, type Locator, type Page } from '@playwright/test';
import { analyzeMonth, fakeChessCom } from './chesscom';

/** Drags a piece on the board with the mouse, like a player. */
async function drag(board: Locator, uci: string, orientation: 'white' | 'black') {
  const box = (await board.locator('cg-board').boundingBox())!;
  const at = (square: string) => {
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]) - 1;
    const size = box.width / 8;
    const col = orientation === 'white' ? file : 7 - file;
    const row = orientation === 'white' ? 7 - rank : rank;
    return { x: box.x + (col + 0.5) * size, y: box.y + (row + 0.5) * size };
  };
  const mouse = board.page().mouse;
  const [from, to] = [at(uci.slice(0, 2)), at(uci.slice(2, 4))];
  await mouse.move(from.x, from.y);
  await mouse.down();
  await mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await mouse.move(to.x, to.y, { steps: 4 });
  await mouse.up();
}

/** A picture for the notes, once the pieces stand still. */
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}

// Game review (D-090 to D-095): the story, key moves, lines on the board, and finding a
// better move for each of your own errors.
test('review a game: story, key moves, engine lines, and learn from your mistakes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  const main = page.getByRole('main');
  await analyzeMonth(page);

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
  const title = review.getByTestId('move-status').locator('.status-title');
  const lines = review.getByTestId('review-lines');
  for (let i = 0; i < 10 && !(await lines.count()); i++) {
    await review.getByTestId('next-key').click();
  }
  await expect(lines).toBeVisible();
  const error = (await title.textContent())!;
  // The move list follows: the current move is inside the visible part of the list.
  const inList = await review.locator('.review-moves').evaluate((list) => {
    const box = list.getBoundingClientRect();
    const row = list.querySelector('.current')!.getBoundingClientRect();
    return row.top >= box.top && row.bottom <= box.bottom;
  });
  expect(inList).toBe(true);

  // One button swaps the game's move for the best one, and back (D-555).
  const best = review.getByTestId('show-best');
  await best.click();
  await expect(best).toHaveAttribute('aria-pressed', 'true');
  await expect(review.getByTestId('best-status')).toContainText('is the best move');
  await shot(page, 'best-laptop');
  await best.click();
  await expect(title).toHaveText(error);

  // A line's second move shows on the board, the arrow keys go on, Escape goes back.
  const better = lines.getByRole('list', { name: 'The better line' }).getByRole('button');
  await better.nth(1).click();
  await expect(better.nth(1)).toHaveAttribute('aria-current', 'step');
  await expect(review.locator('.board-wrap')).toHaveAttribute('aria-label', /engine's line/);
  await page.keyboard.press('ArrowRight');
  await expect(better.nth(2)).toHaveAttribute('aria-current', 'step');
  await page.keyboard.press('Escape');
  await expect(better.nth(2)).not.toHaveAttribute('aria-current', 'step');
  await expect(title).toHaveText(error);

  // The better line is playable on the board (D-380).
  const wrap = review.locator('.board-wrap');
  const walk = review.getByTestId('line-panel');
  await lines.getByTestId('play-line').click();
  await expect(walk).toHaveAttribute('data-status', 'find');
  await expect(lines).toHaveCount(0);
  await review.getByTestId('line-show').click();
  await expect(review.getByTestId('line-show')).toBeDisabled();
  await drag(wrap, (await walk.getAttribute('data-next'))!, 'black');
  await expect(review.getByTestId('line-played')).toBeVisible();
  // The other side answers by itself.
  await expect(walk).toContainText('Your turn');
  // Another answer than the line's: White's better move stands, and Black's answer is yours to
  // choose (D-650).
  await review.getByTestId('line-both').click();
  await expect(review.getByTestId('play-panel')).toContainText('Play a move for Black');
  await expect(review.getByTestId('play-both')).toBeChecked();
  await review.getByTestId('play-both').uncheck();
  await review.getByTestId('play-stop').click();
  await expect(title).toHaveText(error);

  // The game's next move, played on the board, goes on in the game (D-381).
  await review.getByRole('button', { name: 'First position' }).click();
  await drag(wrap, 'c2c4', 'black');
  await expect(title).toContainText('1. c4');
  // Any other move is answered by the engine.
  await drag(wrap, 'a7a5', 'black');
  await expect(review.getByTestId('play-panel').getByTestId('play-reply')).toBeVisible({
    timeout: 30_000,
  });
  // The engine's reply comes off the board when you play both sides, and yours goes there (D-650).
  const play = review.getByTestId('play-panel');
  const both = review.getByTestId('play-both');
  await both.check();
  await expect(play.getByTestId('play-open')).toContainText('Now move for White');
  await drag(wrap, 'b2b4', 'black');
  await expect(play).toContainText('b4');
  await expect(play.getByTestId('play-open')).toContainText('Your turn again', {
    timeout: 30_000,
  });
  await shot(page, 'both-laptop');
  await drag(wrap, 'a5b4', 'black');
  await expect(play.getByTestId('play-open')).toContainText('Now move for White', {
    timeout: 30_000,
  });
  // Off again, the engine answers your last move.
  await both.uncheck();
  await expect(play.getByTestId('play-reply')).toContainText('Your turn again');
  await review.getByTestId('play-stop').click();
  await review.getByRole('button', { name: 'First position' }).click();
  for (let i = 0; i < 10 && !(await lines.count()); i++) {
    await review.getByTestId('next-key').click();
  }
  await expect(title).toHaveText(error);

  // The mistake is playable (D-181): the game's move is refused and punished on the board,
  // it can be taken back, and the better move gets an answer and another turn.
  const board = review.locator('.board-wrap');
  await review.getByTestId('try-move').click();
  const panel = review.getByTestId('play-panel');
  await expect(panel).toHaveAttribute('data-status', 'find');
  await expect(lines).toHaveCount(0);
  await drag(board, (await panel.getAttribute('data-played'))!, 'black');
  await expect(panel).toHaveAttribute('data-status', 'wrong', { timeout: 30_000 });
  await expect(review.getByTestId('reasons')).toContainText(/the move (you )?played in the game/);
  await expect(panel.getByTestId('play-reply')).toContainText('The engine played');
  await review.getByTestId('play-back').click();
  await expect(panel).toHaveAttribute('data-status', 'find');
  await drag(board, (await panel.getAttribute('data-best'))!, 'black');
  await expect(panel).toHaveAttribute('data-status', 'good', { timeout: 30_000 });
  await expect(panel.getByTestId('play-reply')).toContainText('Your turn again');
  await review.getByTestId('play-stop').click();
  await expect(title).toHaveText(error);

  // Back goes to the summary, and forward to the same move (D-473).
  await page.goBack();
  await expect(review.getByTestId('review-summary')).toBeVisible();
  await page.goForward();
  await expect(title).toHaveText(error);

  // A move that was fine but not the best has it too, and stepping on leaves it.
  const step = review.getByRole('button', { name: 'Next move' });
  await review.getByRole('button', { name: 'First position' }).click();
  await expect(best).toBeDisabled();
  for (let i = 0; i < 60; i++) {
    await step.click();
    if (
      /is excellent|is a good move/.test((await title.textContent())!) &&
      (await best.isEnabled())
    )
      break;
  }
  await expect(title).toHaveText(/is excellent|is a good move/);
  await shot(page, 'good-laptop');
  await best.click();
  await expect(review.getByTestId('best-status')).toBeVisible();
  await expect(note).toContainText('The best line');
  await shot(page, 'good-best');
  await step.click();
  await expect(review.getByTestId('best-status')).toHaveCount(0);

  // Learn: the game's own move is refused with a reason, the best move is accepted.
  await review.getByRole('link', { name: 'Summary' }).click();
  await review.getByTestId('start-learn').click();
  const learn = review.getByTestId('learn');
  await expect(learn).toHaveAttribute('data-status', 'find');
  await expect(lines).toHaveCount(0);
  const played = (await learn.getAttribute('data-played'))!;
  const input = review.getByPlaceholder('e4 or Nf3');
  await input.fill(played);
  await input.press('Enter');
  await expect(review.getByTestId('reasons')).toContainText('the move you played in the game', {
    timeout: 30_000,
  });
  await input.fill((await learn.getAttribute('data-best'))!);
  await input.press('Enter');
  await expect(learn).toHaveAttribute('data-status', 'solved');
  await expect(lines).toBeVisible();
  await review.getByTestId('learn-next').click();

  // Skip the rest and read the result.
  const finished = review.getByTestId('learn-finished');
  for (let i = 0; i < 20 && !(await finished.count()); i++) {
    await review.getByRole('button', { name: 'Skip', exact: true }).click();
  }
  await expect(finished).toContainText('found with help');

  // On a phone nothing runs off the side.
  await page.setViewportSize({ width: 390, height: 844 });
  await finished.getByRole('button', { name: /found with help/ }).click();
  await expect(note).toBeVisible();
  // What the move was, the board and the step buttons are on the first screen, in that order.
  const order = [];
  for (const part of ['.board-status', '.board-wrap', '.review-buttons']) {
    await expect(review.locator(part).first()).toBeInViewport({ ratio: 1 });
    order.push((await review.locator(part).first().boundingBox())!.y);
  }
  expect(order).toEqual([...order].sort((a, b) => a - b));
  for (const part of ['.stage-panel', '.player-strip', '.review-buttons']) {
    const box = (await review.locator(part).first().boundingBox())!;
    expect(box.x + box.width, part).toBeLessThanOrEqual(390);
  }

  await best.click();
  await expect(review.getByTestId('best-status')).toBeInViewport();
  await shot(page, 'best-phone');

  // On the Mistakes page, moving a piece on the first position starts it too.
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/#/mistakes');
  await main.locator('tbody tr').first().getByRole('button').first().click();
  const detail = main.getByTestId('mistake-detail');
  await expect(detail.getByTestId('try-move')).toBeVisible();
  const side = (await detail.getAttribute('data-side')) as 'white' | 'black';
  // The better line can be played (D-380).
  await detail.getByTestId('play-line').click();
  const walkHere = detail.getByTestId('line-panel');
  await drag(detail.locator('.board-wrap'), (await walkHere.getAttribute('data-next'))!, side);
  await expect(detail.getByTestId('line-played')).toBeVisible();
  await detail.getByTestId('line-stop').click();
  await drag(detail.locator('.board-wrap'), (await detail.getAttribute('data-best'))!, side);
  await expect(detail.getByTestId('play-panel')).toHaveAttribute('data-status', 'good', {
    timeout: 30_000,
  });
  await expect(detail.getByTestId('play-reply')).toBeVisible();
  await detail.getByTestId('play-stop').click();
  await expect(detail.getByTestId('explanation-facts')).toBeVisible();
});

// A reviewed game was scanned in full, so it counts as analyzed (D-430).
test('a game you review gets its accuracy on the Games page', async ({ page }) => {
  await fakeChessCom(page);
  await page.goto('/#/import');
  const main = page.getByRole('main');
  await main.getByPlaceholder('username').fill('haseebatchess');
  await main.getByRole('button', { name: 'Import all games' }).click();
  await expect(main.getByRole('status')).toContainText('4 new games');
  await page.goto('/#/games');
  await expect(main.getByText('4 games are waiting for analysis.')).toBeVisible();
  await expect(main.getByText('Not analyzed yet')).toHaveCount(4);

  await main
    .getByRole('link', { name: /^Review the game against/ })
    .first()
    .click();
  const yours = main.locator('.player-strip', { has: page.locator('.player-you') });
  await expect(yours.locator('.player-accuracy')).toBeVisible({ timeout: 120_000 });
  const accuracy = (await yours.locator('.player-accuracy').textContent())!;

  await page.goto('/#/games');
  await expect(main.getByText('3 games are waiting for analysis.')).toBeVisible();
  await expect(main.locator('tbody tr').first()).toContainText(accuracy);
  await expect(main.getByText('Not analyzed yet')).toHaveCount(3);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/games.png` });
});
