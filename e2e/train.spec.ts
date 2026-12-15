import { expect, test } from '@playwright/test';
import { fakeChessCom } from './chesscom';

// The main flow: import games, analyze them with Stockfish, get puzzles from the
// mistakes, solve one, then create an account and sync.
test('import, analyze, puzzle, sign up and sync', async ({ page }) => {
  await fakeChessCom(page);
  await page.goto('/');
  expect(await page.evaluate(() => globalThis.crossOriginIsolated)).toBe(true);

  // Import: the fixture has 1 rapid, 2 blitz and 1 bullet game.
  const main = page.getByRole('main');
  await main.getByPlaceholder('username').fill('haseebatchess');
  await main.getByLabel('blitz').check();
  await main.getByLabel('bullet').check();
  await main.getByRole('button', { name: 'Import' }).click();
  await expect(main.getByRole('status')).toHaveText('Done. 4 new games from haseebatchess.');

  // Analyze all four.
  const nav = page.getByRole('navigation');
  await nav.getByRole('button', { name: 'Games' }).click();
  await main.getByRole('button', { name: 'Analyze' }).click();
  const progress = main.getByTestId('analysis-progress');
  await expect(progress).toContainText('4 / 4 games', { timeout: 240_000 });
  await expect(main.getByText('4 games imported, 4 analyzed, 0 waiting.')).toBeVisible();

  // Mistakes were found and turned into puzzles.
  await nav.getByRole('button', { name: 'Puzzles' }).click();
  await expect(main.getByText(/^Puzzle 1 of \d+$/)).toBeVisible();
  await expect(main.locator('cg-board')).toBeVisible();

  // Solve it: find the mistake behind the shown position in the page's database,
  // then play the engine's best move with two clicks (chessground accepts click-click).
  const fen = await main.getByTestId('puzzle').getAttribute('data-fen');
  const best = await page.evaluate(async (fen) => {
    const open = indexedDB.open('movetrace');
    const idb = await new Promise<IDBDatabase>((ok) => (open.onsuccess = () => ok(open.result)));
    const all = await new Promise<{ fenBefore: string; bestUci: string }[]>((ok) => {
      const req = idb.transaction('mistakes').objectStore('mistakes').getAll();
      req.onsuccess = () => ok(req.result as { fenBefore: string; bestUci: string }[]);
    });
    idb.close();
    return all.find((m) => m.fenBefore === fen)?.bestUci;
  }, fen);
  expect(best).toBeTruthy();
  const box = (await main.locator('cg-board').boundingBox())!;
  const blackView = fen!.split(' ')[1] === 'b';
  const square = (sq: string) => {
    const file = sq.charCodeAt(0) - 97;
    const rank = Number(sq[1]) - 1;
    const col = blackView ? 7 - file : file;
    const row = blackView ? rank : 7 - rank;
    const size = box.width / 8;
    return { x: box.x + (col + 0.5) * size, y: box.y + (row + 0.5) * size };
  };
  for (const sq of [best!.slice(0, 2), best!.slice(2, 4)]) {
    const { x, y } = square(sq);
    await page.mouse.click(x, y);
  }
  await expect(main.getByText('Correct.')).toBeVisible({ timeout: 30_000 });

  // Account: sign up, which also sends the games and mistakes to the API.
  await nav.getByRole('button', { name: 'Account' }).click();
  await main.getByRole('button', { name: 'New here? Create an account' }).click();
  await main.getByLabel('Email').fill('e2e@example.com');
  await main.getByLabel(/^Password/).fill('correct horse battery');
  await main.getByRole('button', { name: 'Create account' }).click();
  await expect(main.getByRole('status')).toHaveText(
    'Logged in. Restored 0 mistakes and 0 reviews, sent 4 games.',
  );
  await expect(main.getByText('Logged in as e2e@example.com.')).toBeVisible();
});
