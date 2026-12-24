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
  await expect(card.getByTestId('start-deep')).toBeEnabled({ timeout: 120_000 });
  await card.getByTestId('start-deep').click();
  await expect(card.getByRole('progressbar', { name: 'Deep scan progress' })).toBeVisible();

  // Stopping and starting again goes on; leaving the page doesn't stop it.
  await expect(card).toContainText(/[1-9]\d* of \d+ positions/);
  await card.getByRole('button', { name: 'Stop' }).click();
  await card.getByTestId('start-deep').click();
  await expect(card).toContainText(/[1-9]\d* of \d+ positions/);
  await page.evaluate(() => (window.location.hash = '#/games'));
  const chip = page.getByTestId('deep-chip');
  await expect(chip).toContainText('Deep scan ready', { timeout: 240_000 });
  await chip.click();

  // Opened after it was done, so the review is the deep one.
  await expect(card).toContainText('Your stats, mistakes and puzzles stay with the normal scan');
  await expect(chip).toHaveCount(0);
  await expect(main).toContainText('at depth 18');
  await card.getByRole('button', { name: 'Show the normal scan' }).click();
  await expect(main).toContainText('at depth 14');
  await card.getByTestId('show-deep').click();
  await expect(main).toContainText('at depth 18');
  expect(await mistakes()).toBe(before);

  // It is saved: a reload shows it at once.
  await page.reload();
  await expect(main).toContainText('at depth 18');
});
