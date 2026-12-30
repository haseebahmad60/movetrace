import { expect, test } from '@playwright/test';
import { givePhoneBack, pressBack } from './back';
import { openPage } from './nav';
import { BUY_ME_A_COFFEE_URL } from '../apps/web/src/ui/links';

// Quick checks that need no games: every page opens, and the support link is there.
test('every page opens with an empty database', async ({ page }) => {
  await page.goto('/');
  const main = page.getByRole('main');
  for (const name of [
    'Home',
    'Import',
    'Games',
    'Mistakes',
    'Puzzles',
    'Deja vu',
    'Openings',
    'Progress',
    'Clock',
    'Settings',
  ]) {
    await openPage(page, name);
    await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
  }
  // Each says what will be there, and has the step that brings it (D-478).
  for (const name of ['Games', 'Mistakes', 'Puzzles', 'Deja vu', 'Openings', 'Progress']) {
    await openPage(page, name);
    await expect(main.getByTestId('nothing-yet')).toContainText('Start with your games');
  }
  await openPage(page, 'Clock');
  await expect(main.getByRole('heading', { level: 1, name: 'Clock report' })).toBeVisible();
  await expect(main.getByTestId('nothing-yet')).toContainText('needs analyzed games');
  await main.getByRole('button', { name: 'Import games' }).click();
  await expect(main.getByLabel('Chess.com username')).toBeVisible();
});

// The link shows only once there is a real page to send people to (D-077).
test('the Buy me a coffee link is in the footer and on Settings, once it has a page', async ({
  page,
}) => {
  await page.goto('/');
  const footer = page.getByRole('contentinfo').getByRole('link', { name: /coffee/i });
  const settings = page.getByRole('main').getByRole('link', { name: /coffee/i });
  if (!BUY_ME_A_COFFEE_URL) {
    await expect(footer).toHaveCount(0);
    return;
  }
  await expect(footer).toHaveAttribute('href', BUY_ME_A_COFFEE_URL);
  await openPage(page, 'Settings');
  await expect(settings).toHaveAttribute('href', BUY_ME_A_COFFEE_URL);
});

// The pages load while the player looks at the first one (D-481).
test('after a moment every page opens without asking for its file', async ({ page }) => {
  const last = page.waitForResponse(/SettingsPage-.*\.js$/);
  await page.goto('/');
  await last;
  // As after an update of the site: the files of this version are gone.
  await page.route('**/assets/*Page-*.js', (route) => route.fulfill({ status: 404, body: '' }));
  const main = page.getByRole('main');
  for (const name of ['Puzzles', 'Deja vu', 'Games', 'Import', 'Progress', 'Clock']) {
    await openPage(page, name);
    await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
  }
  await expect(main.getByTestId('page-error')).toHaveCount(0);
});

// After a deploy an open tab asks for page files that are gone (D-195).
test('a tab from before an update reloads itself once, for a page the player opens', async ({
  page,
}) => {
  let gone = true;
  let reloads = 0;
  await page.route('**/assets/SettingsPage-*.js', (route) =>
    gone ? route.fulfill({ status: 404, body: '' }) : route.continue(),
  );
  await page.route('**/assets/OpeningsPage-*.js', (route) => route.fulfill({ status: 404 }));
  const ahead = page.waitForResponse(/SettingsPage-.*\.js$/);
  await page.goto('/');
  // The new version is there after the reload: the first request of the new page unlocks it.
  page.on('request', (r) => {
    if (!r.isNavigationRequest()) return;
    gone = false;
    reloads++;
  });
  // Loading ahead found the files missing. Nobody waits for them, so nothing happens.
  await ahead;
  await page.waitForTimeout(500);
  expect(reloads).toBe(0);
  await openPage(page, 'Settings');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  expect(reloads).toBe(1);

  // Still broken after our own reload: a message, not a loop.
  await openPage(page, 'Openings');
  await expect(main.getByTestId('page-error')).toContainText('This page could not be loaded');
});

// Right after a deploy the main file itself can be missing for a moment (D-202).
test('the app starts by itself when its main file was missing for a moment', async ({ page }) => {
  let missing = 2;
  await page.route('**/assets/index-*.js', (route) =>
    missing-- > 0 ? route.fulfill({ status: 404, body: '' }) : route.continue(),
  );
  await page.goto('/#/settings');
  const settings = page.getByRole('main').getByRole('heading', { name: 'Settings', level: 1 });
  await expect(settings).toBeVisible({ timeout: 15_000 });

  // Missing for good: a message after three tries, not a loop.
  missing = 1000;
  await page.reload();
  await expect(page.getByText('Movetrace could not load.')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(2_000);
  expect(missing).toBe(996);
});

test('a wrong password is refused', async ({ page }) => {
  await page.goto('/');
  await openPage(page, 'Settings');
  const main = page.getByRole('main');
  await main.getByLabel('Email').fill('nobody@example.com');
  await main.getByLabel(/^Password/).fill('not the right one');
  await main.getByRole('button', { name: 'Log in' }).click();
  await expect(main.getByText('Wrong email or password')).toBeVisible();
});

test('dark theme, and a backup round trip with no data lost or overwritten', async ({ page }) => {
  await page.goto('/#/settings');
  const main = page.getByRole('main');
  await main.getByTestId('theme').getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  const download = page.waitForEvent('download');
  await expect(main.getByTestId('backup')).toContainText('You have not made one');
  await main.getByRole('button', { name: 'Export a backup' }).click();
  await expect(main.getByTestId('backup')).toContainText('Last one:');
  const file = await (await download).path();
  const { readFileSync } = await import('node:fs');
  const backup = JSON.parse(readFileSync(file, 'utf8'));
  expect(backup.format).toBe('movetrace-backup');
  expect(backup.version).toBe(4);

  // A broken file is refused with a reason, and nothing changes.
  await main.getByLabel('Import a backup').setInputFiles({
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"format":"something else"}'),
  });
  await expect(main.getByTestId('backup')).toContainText('not a Movetrace backup');

  // The real file shows what it would do before writing anything.
  await main.getByLabel('Import a backup').setInputFiles(file);
  await expect(main.getByTestId('import-plan')).toContainText('Nothing is written until');
  await main.getByRole('button', { name: "Add what's new" }).click();
  await expect(main.getByTestId('backup')).toContainText('Imported.');
});

test('promotion asks for a piece, and an underpromotion is checked as chosen', async ({ page }) => {
  await givePhoneBack(page);
  await page.goto('/');
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
  // One puzzle whose answer is e8=N+, forking the king on g7 and the queen on d6.
  const fen = '8/4P1k1/3q4/8/8/8/8/4K3 w - - 0 1';
  await page.evaluate(async (fen) => {
    const req = indexedDB.open('movetrace');
    const db: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)));
    const tx = db.transaction(['games', 'mistakes'], 'readwrite');
    tx.objectStore('games').put({
      id: 'chesscom:promo',
      platform: 'chesscom',
      platformGameId: 'promo',
      account: 'tester',
      url: 'https://www.chess.com/game/live/1',
      pgn: '1. e4 *',
      playedAt: Date.now(),
      timeClass: 'rapid',
      timeControl: '600',
      color: 'white',
      result: 'win',
      opponent: 'x',
      playerRating: null,
      opponentRating: null,
      openingEco: null,
    });
    tx.objectStore('mistakes').put({
      id: 'chesscom:promo:40',
      gameId: 'chesscom:promo',
      ply: 40,
      fenBefore: fen,
      playedSan: 'Kd2',
      playedUci: 'e1d2',
      bestUci: 'e7e8n',
      bestLine: ['e7e8n', 'g7f7', 'e8d6', 'f7e6'],
      kind: 'missed_win',
      winBefore: 60,
      winAfter: 20,
      drop: 40,
      phase: 'endgame',
      clockSeconds: null,
      positionKey: fen.split(' ').slice(0, 4).join(' '),
      structureKey: 'x',
      motifs: [],
    });
    await new Promise((r) => (tx.oncomplete = r));
  }, fen);
  await page.reload();
  await openPage(page, 'Puzzles');
  const main = page.getByRole('main');
  const puzzle = main.getByTestId('puzzle');
  await expect(puzzle).toHaveAttribute('data-best', 'e7e8n');

  const click = async (sq: string) => {
    // The whole board must be on screen: e1 is below the fold on a short window.
    await main.locator('cg-board').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const box = (await main.locator('cg-board').boundingBox())!;
    const size = box.width / 8;
    const col = sq.charCodeAt(0) - 97;
    const row = 8 - Number(sq[1]);
    await page.mouse.click(box.x + (col + 0.5) * size, box.y + (row + 0.5) * size);
  };

  // Cancel puts the pawn back and nothing is judged.
  await click('e7');
  await click('e8');
  const picker = main.getByRole('dialog', { name: 'Promote the pawn to' });
  await expect(picker).toBeVisible();
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect(picker).toHaveCount(0);
  await expect(puzzle).toHaveAttribute('data-status', 'solving');
  // The Back of a phone does the same (D-624).
  await click('e7');
  await click('e8');
  await expect(picker).toBeVisible();
  expect(await pressBack(page)).toBe(true);
  await expect(picker).toHaveCount(0);
  await expect(puzzle).toHaveAttribute('data-status', 'solving');

  // A wrong move gets one more chance (D-055): the piece goes back, with a note.
  await expect(main.getByTestId('puzzle-rating')).toContainText('Puzzle rating 1500?');
  await click('e1');
  await click('f1');
  await expect(main.getByTestId('try-again')).toBeVisible({ timeout: 30_000 });
  await expect(puzzle).toHaveAttribute('data-status', 'solving');

  // The hint rings the piece to move.
  await main.getByTestId('hint').click();
  await expect(main.getByText('Move the ringed piece.')).toBeVisible();

  // Picking the knight plays e7e8n, which is the answer.
  await click('e7');
  await click('e8');
  await picker.getByRole('button', { name: 'Knight' }).click();
  // The fork is only half of it (D-170): the opponent answers, then the queen is taken.
  await expect(puzzle).toHaveAttribute('data-best', /d6$/, { timeout: 30_000 });
  await expect(main.getByText('Move 2 of 2')).toBeVisible();
  await expect(puzzle).toHaveAttribute('data-status', 'solving');
  await click('e8');
  await click('d6');
  await expect(main.getByTestId('puzzle-solved')).toContainText('Solved, with some help');
  await page.keyboard.press('Shift'); // Stay here: auto-next would move on (D-221).
  // Solved with help: rated as half a point, and the puzzle's themes are listed.
  await expect(main.getByTestId('rating-change')).toBeVisible();
  await expect(main.getByTestId('puzzle-facts')).toContainText('Promotion');
});

// A request that never ends gives no error, so nothing else would tell the player (D-324).
test('a page that does not arrive offers a reload after 10 seconds', async ({ page }) => {
  const main = page.getByRole('main');
  let silent = true;
  await page.route('**/assets/ImportPage-*.js', (route) => (silent ? undefined : route.continue()));
  await page.goto('/');
  await openPage(page, 'Import');
  await expect(main.getByText('Loading...')).toBeVisible();
  await expect(main.getByTestId('slow-load')).toBeVisible({ timeout: 15_000 });
  silent = false;
  await main.getByRole('button', { name: 'Reload the page' }).click();
  await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(main.getByTestId('slow-load')).toHaveCount(0);
});
