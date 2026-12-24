import { expect, test } from '@playwright/test';

// The deep scan of one game (D-370 to D-372), with the real engine.
test('deep scan a game, leave the page meanwhile, and switch between both scans', async ({
  page,
}) => {
  await page.goto('/');
  const main = page.getByRole('main');
  await main.getByTestId('try-sample').click();
  await expect(main.getByText(/All \d+ games are analyzed\./)).toBeVisible({ timeout: 240_000 });
  const mistakes = () =>
    page.evaluate(
      () =>
        new Promise<string>((resolve, reject) => {
          const open = indexedDB.open('movetrace');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const all = open.result.transaction('mistakes').objectStore('mistakes').getAll();
            all.onsuccess = () => {
              open.result.close();
              resolve(JSON.stringify(all.result));
            };
          };
        }),
    );
  const before = await mistakes();

  // A real scan at full depth takes minutes on a test machine. The page asks for the real
  // depth, and the engine gets a small node limit instead.
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      if (typeof args[0] === 'string') args[0] = args[0].replace(/ nodes \d+/, ' nodes 150000');
      return Reflect.apply(post, this, args);
    } as typeof post;
  });
  const game = '#/review?game=chesscom:186351176784';
  await page.evaluate((hash) => (window.location.hash = hash), game);
  const card = main.getByTestId('deep-scan');
  const start = card.getByTestId('start-deep');
  await expect(start).toBeEnabled({ timeout: 120_000 });

  // Easy to find (D-373): inside a small laptop window without scrolling, in every view.
  await page.setViewportSize({ width: 1366, height: 625 });
  await expect(start).toBeInViewport({ ratio: 1 });
  await main.getByTestId('start-review').click();
  await expect(start).toBeInViewport({ ratio: 1 });
  await main.getByRole('button', { name: '← Summary' }).click();
  await main.getByTestId('start-learn').click();
  await expect(start).toBeInViewport({ ratio: 1 });
  await card.getByTestId('start-deep').click();
  await expect(card.getByRole('progressbar', { name: 'Deep scan progress' })).toBeVisible();

  // Stopping and starting again goes on; leaving the page doesn't stop it.
  await expect(card).toContainText(/Deep scan: [1-9]\d* of \d+/);
  await card.getByRole('button', { name: 'Stop' }).click();
  await card.getByTestId('start-deep').click();
  await expect(card).toContainText(/Deep scan: [1-9]\d* of \d+/);
  await page.evaluate(() => (window.location.hash = '#/games'));
  const chip = page.getByTestId('deep-chip');
  await expect(chip).toContainText('Deep scan ready', { timeout: 240_000 });
  await chip.click();

  // Opened after it was done, so the review is the deep one.
  await expect(card).toContainText('You see the deep scan');
  await expect(main.getByTestId('deep-result')).toContainText(
    'Your stats, mistakes and puzzles stay with the normal scan',
  );
  await expect(chip).toHaveCount(0);
  await expect(main).toContainText('at depth 18');
  await card.getByTestId('switch-scan').click();
  await expect(main).toContainText('at depth 14');
  await card.getByTestId('switch-scan').click();
  await expect(main).toContainText('at depth 18');
  expect(await mistakes()).toBe(before);

  // The games list (D-374): this game has one, and a game never reviewed can get one there.
  await page.evaluate(() => (window.location.hash = '#/games'));
  await expect(main.getByRole('link', { name: /^See the deep scan of/ })).toHaveCount(1);
  const fresh = main.getByRole('button', { name: /^Deep scan the game against/ }).first();
  await page.setViewportSize({ width: 1366, height: 625 });
  await fresh.scrollIntoViewIfNeeded();
  await expect(fresh).toBeInViewport({ ratio: 1 });
  await fresh.click();
  await expect(main.getByRole('button', { name: /^Stop the deep scan of/ })).toBeVisible();
  await expect(fresh).toBeDisabled();
  await expect(main.getByRole('link', { name: /^See the deep scan of/ })).toHaveCount(2, {
    timeout: 240_000,
  });
  expect(await mistakes()).toBe(before);
  await page.evaluate((hash) => (window.location.hash = hash), game);

  // It is saved: a reload shows it at once.
  await page.reload();
  await expect(main).toContainText('at depth 18');
});
