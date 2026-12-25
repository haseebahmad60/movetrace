import { expect, test, type Page } from '@playwright/test';

/** `count` won endings, each its own puzzle of three moves for White. */
async function addPuzzles(page: Page, count: number) {
  await page.goto('/');
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(async (count) => {
    const open = indexedDB.open('movetrace');
    const db: IDBDatabase = await new Promise((r) => (open.onsuccess = () => r(open.result)));
    const tx = db.transaction(['games', 'mistakes'], 'readwrite');
    for (let i = 0; i < count; i++) {
      const id = `chesscom:line${i}`;
      const file = 'abcdefgh'[i]!;
      // A pawn on another file each time (from c on), so no two games share a position.
      const row = `${i + 2}p${5 - i || ''}`;
      const fen = `6k1/${row}/8/8/8/8/1R6/R5K1 w - - 0 1`;
      tx.objectStore('games').put({
        id,
        platform: 'chesscom',
        platformGameId: `line${i}`,
        account: 'tester',
        url: 'https://www.chess.com/game/live/1',
        pgn: '1. e4 *',
        playedAt: Date.now() - i * 1000,
        timeClass: i % 2 ? 'blitz' : 'rapid',
        timeControl: '600',
        color: 'white',
        result: i % 2 ? 'win' : 'loss',
        opponent: `rival-${file}`,
        playerRating: null,
        opponentRating: null,
        openingEco: null,
      });
      tx.objectStore('mistakes').put({
        id: `${id}:40`,
        gameId: id,
        ply: 40,
        fenBefore: fen,
        playedSan: 'Kf1',
        playedUci: 'g1f1',
        bestUci: 'b2b7',
        bestLine: ['b2b7', 'g8f8', 'a1a8', 'f8e8'],
        kind: 'missed_win',
        winBefore: 95,
        winAfter: 50,
        drop: 45,
        phase: 'endgame',
        clockSeconds: null,
        positionKey: fen.split(' ').slice(0, 4).join(' '),
        structureKey: `s${i}`,
        motifs: [],
      });
    }
    await new Promise((r) => (tx.oncomplete = r));
  }, count);
}

const attempts = (page: Page) =>
  page.evaluate(async () => {
    const open = indexedDB.open('movetrace');
    const db: IDBDatabase = await new Promise((r) => (open.onsuccess = () => r(open.result)));
    const all = db.transaction('attempts').objectStore('attempts').getAll();
    return new Promise<number>((r) => (all.onsuccess = () => r(all.result.length)));
  });

test('a double click on Show the answer counts once (D-440)', async ({ page }) => {
  await addPuzzles(page, 3);
  await page.goto('/#/puzzles');
  await page.reload();
  const main = page.getByRole('main');
  await expect(main.getByTestId('puzzle')).toHaveAttribute('data-status', 'solving');
  await main.getByRole('button', { name: 'Show the answer' }).dblclick();
  await expect(main.getByTestId('puzzle-failed')).toBeVisible();
  await page.waitForTimeout(300);
  expect(await attempts(page)).toBe(1);
});

test('an answer on its way never lands on another puzzle (D-440)', async ({ page }) => {
  await addPuzzles(page, 3);
  await page.goto('/#/puzzles');
  await page.reload();
  const main = page.getByRole('main');
  const puzzle = main.getByTestId('puzzle');
  await expect(puzzle).toHaveAttribute('data-status', 'solving');
  await main.getByLabel('Type a move').fill((await puzzle.getAttribute('data-best'))!);
  await main.getByRole('button', { name: 'Play', exact: true }).click();
  // Checked on every frame: the answer comes after 0.6 seconds, and the change must be sooner.
  await page.waitForFunction(() => document.querySelector('[data-status="replying"]'));
  await main.getByLabel('Order').selectOption('grouped');
  // Longer than the opponent's answer takes.
  await page.waitForTimeout(2_500);
  await expect(main.getByText(/^\s*Move 1 of/)).toBeVisible();
  await expect(puzzle).toHaveAttribute('data-fen', / w - - 0 1$/);
  await expect(puzzle).toHaveAttribute('data-status', 'solving');
});

test('the Games page is filtered, analyzes what it shows, and fits a phone (D-443)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await addPuzzles(page, 6);
  await page.goto('/#/games');
  await page.reload();
  const main = page.getByRole('main');
  const reviews = main.getByRole('link', { name: /^Review the game/ });
  await expect(reviews).toHaveCount(6);
  // On the screen without scrolling sideways.
  const link = (await reviews.first().boundingBox())!;
  expect(link.x + link.width).toBeLessThan(390);

  const filters = main.getByTestId('game-filters');
  await filters.getByLabel('Time control').selectOption('blitz');
  await expect(reviews).toHaveCount(3);
  await expect(main.getByRole('button', { name: 'Analyze 3 games' })).toBeVisible();
  await filters.getByLabel('Opponent').fill('RIVAL-B');
  await expect(reviews).toHaveCount(1);

  // Back from a review comes to the same list.
  await reviews.first().click();
  await expect(main.getByRole('heading', { name: 'Game review' })).toBeVisible();
  await page.goBack();
  await expect(reviews).toHaveCount(1);
  await filters.getByLabel('Result').selectOption('loss');
  await expect(main.getByText('No game fits these filters.')).toBeVisible();
  await filters.getByRole('button', { name: 'Show all games' }).click();
  await expect(reviews).toHaveCount(6);

  // The number can be cleared and typed again.
  const box = main.getByLabel('Games to analyze (newest first)');
  await box.fill('');
  await box.pressSequentially('2');
  await expect(box).toHaveValue('2');
  await expect(main.getByRole('button', { name: 'Analyze 2 games' })).toBeVisible();
});

test('the Games page adds up what it shows, and opens the move where a win slipped (D-510)', async ({
  page,
}) => {
  // Three lost rapid games and three won blitz games.
  await addPuzzles(page, 6);
  await page.evaluate(async () => {
    const open = indexedDB.open('movetrace');
    const db: IDBDatabase = await new Promise((r) => (open.onsuccess = () => r(open.result)));
    const tx = db.transaction(['games', 'analyses'], 'readwrite');
    const games = tx.objectStore('games');
    const get = games.get('chesscom:line0');
    get.onsuccess = () => games.put({ ...get.result, pgn: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *' });
    tx.objectStore('analyses').put({
      gameId: 'chesscom:line0',
      depth: 14,
      // White is winning until 2. Nf3.
      positions: [20, 20, 700, 0, 0, 0, 0].map((cp) => ({ eval: { cp }, bestUci: 'a2a3' })),
      analyzedAt: Date.now(),
      ms: 1,
      history: true,
    });
    await new Promise((r) => (tx.oncomplete = r));
  });
  await page.goto('/#/games');
  await page.reload();
  const main = page.getByRole('main');
  const summary = main.getByTestId('games-summary');
  await expect(summary).toContainText('Score50%');
  await expect(summary).toContainText('3 won, 0 drawn, 3 lost');
  // Haseeb wants the number of moves in the list.
  await expect(main.getByRole('columnheader', { name: 'Moves' })).toBeVisible();

  const filters = main.getByTestId('game-filters');
  await filters.getByLabel('Your color').selectOption('black');
  await expect(main.getByText('No game fits these filters.')).toBeVisible();
  await filters.getByLabel('Your color').selectOption('white');
  await filters.getByLabel('Time control').selectOption('blitz');
  await expect(summary).toContainText('Score100%');
  await filters.getByRole('button', { name: 'Show all games' }).click();

  await summary.getByRole('button', { name: 'Show it' }).click();
  await expect(main.getByRole('link', { name: /^Review the game/ })).toHaveCount(1);
  await main.getByRole('link', { name: 'was winning' }).click();
  await expect(page).toHaveURL(/game=chesscom.*ply=2/);
  await expect(main.getByRole('heading', { name: 'Game review' })).toBeVisible();
});
