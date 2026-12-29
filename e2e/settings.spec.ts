import { expect, test, type Page } from '@playwright/test';
import { openPage } from './nav';

/*
 * The Settings page (D-340 to D-346): its sections, the look of the board, the account, and
 * taking data out. Every test starts in an empty browser, with games from a made-up backup.
 */

const API = 'http://localhost:3000/api';
const PASSWORD = 'correct horse battery';
/** The player missed 4. Qxf7 mate. */
const FEN = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';

/** Two analyzed games of each player, with a puzzle in both and one try. */
function backup(...players: string[]) {
  const games = players.flatMap((account, p) =>
    [0, 1].map((i) => ({
      id: `chesscom:${500_000 + 10 * p + i}`,
      platform: 'chesscom',
      platformGameId: String(500_000 + 10 * p + i),
      account,
      url: `https://www.chess.com/game/live/${500_000 + 10 * p + i}`,
      pgn: '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. a3 *',
      playedAt: Date.now() - 86_400_000 * (i + 1),
      timeClass: 'rapid',
      timeControl: '600',
      color: 'white',
      result: 'draw',
      opponent: 'someone',
      playerRating: 1200,
      opponentRating: 1200,
      openingEco: null,
    })),
  );
  return {
    format: 'movetrace-backup',
    version: 4,
    exportedAt: Date.now(),
    accounts: players.map((username) => ({
      id: `chesscom:${username}`,
      platform: 'chesscom',
      username,
      lastImportedAt: Date.now() - 86_400_000,
    })),
    games,
    analyses: games.map((g) => ({
      gameId: g.id,
      depth: 14,
      positions: Array.from({ length: 8 }, () => ({ eval: { cp: 0 }, bestUci: null })),
      analyzedAt: 1,
      ms: 1,
    })),
    mistakes: games.map((g) => ({
      id: `${g.id}:6`,
      gameId: g.id,
      ply: 6,
      fenBefore: FEN,
      playedUci: 'a2a3',
      playedSan: 'a3',
      bestUci: 'h5f7',
      winBefore: 100,
      winAfter: 50,
      drop: 50,
      kind: 'missed_win',
      phase: 'opening',
      clockSeconds: 300,
      positionKey: FEN.split(' ').slice(0, 4).join(' '),
      structureKey: '8/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/8',
      motifs: ['missed_mate'],
    })),
    attempts: games
      .filter((_, i) => i % 2 === 0)
      .map((g, i) => ({
        puzzleId: `${g.id}:6`,
        solved: true,
        secondsTaken: 9,
        attemptedAt: Date.now() - 3_600_000 + i,
      })),
    reviews: [],
    settings: [],
  };
}

const settings = (page: Page) => {
  const main = page.getByRole('main');
  return { main, account: main.getByRole('region', { name: 'Account' }) };
};

async function load(page: Page, data: object) {
  await page.goto('/#/settings');
  const { main } = settings(page);
  await main.getByLabel('Import a backup').setInputFiles({
    name: 'settings.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  });
  await main.getByRole('button', { name: "Add what's new" }).click();
  await expect(main.getByTestId('backup')).toContainText('Imported.');
}

async function signUp(page: Page, email: string) {
  const { account } = settings(page);
  await account.getByRole('button', { name: 'New here? Create an account' }).click();
  await account.getByLabel('Email').fill(email);
  await account.getByLabel(/^Password/).fill(PASSWORD);
  await account.getByRole('button', { name: 'Create account' }).click();
  await expect(account).toContainText(`Logged in as ${email}`);
}

/** Rows in this browser's database. */
const rows = (page: Page) =>
  page.evaluate(async () => {
    const open = indexedDB.open('movetrace');
    const db = await new Promise<IDBDatabase>((r) => (open.onsuccess = () => r(open.result)));
    const out: Record<string, number> = {};
    const names = ['accounts', 'games', 'analyses', 'mistakes', 'attempts'];
    const tx = db.transaction(names);
    for (const n of names) {
      const count = tx.objectStore(n).count();
      count.onsuccess = () => (out[n] = count.result);
    }
    await new Promise((r) => (tx.oncomplete = r));
    db.close();
    return out;
  });

test('links open the page at one section, and Back leaves the page', async ({ page }) => {
  await page.goto('/#/settings?section=data');
  const { main } = settings(page);
  const sections = main.getByRole('navigation', { name: 'Sections' });
  const marked = sections.locator('[aria-current]');
  await expect(main.getByRole('heading', { name: 'Your data' })).toBeInViewport();
  await expect(marked).toHaveText('Your data');

  await page.goto('/#/progress?view=practice');
  await main.getByRole('link', { name: 'Change the goal' }).click();
  await expect(main.getByRole('heading', { name: 'Training' })).toBeFocused();
  await expect(marked).toHaveText('Training');

  // The last section can't reach the top of the window, and is marked all the same.
  await sections.getByRole('link', { name: 'About' }).click();
  await expect(main.getByRole('heading', { name: 'About' })).toBeFocused();
  await expect(marked).toHaveText('About');
  await expect(page).toHaveURL(/#\/settings\?section=about$/);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(marked).toHaveText('Account');

  await page.goBack();
  await expect(main.getByRole('heading', { level: 1, name: 'Progress' })).toBeVisible();
});

test('the look of the board counts on every page, also after a reload', async ({ page }) => {
  await load(page, backup('tester'));
  const { main } = settings(page);
  const click = async (square: string) => {
    const board = main.locator('cg-board');
    await board.scrollIntoViewIfNeeded();
    const { width, height } = (await board.boundingBox())!;
    await board.click({
      position: {
        x: ((square.charCodeAt(0) - 97 + 0.5) * width) / 8,
        y: ((8 - Number(square[1]) + 0.5) * height) / 8,
      },
    });
  };
  const frame = main.locator('.board-frame');
  const preview = main.getByTestId('board-preview');

  // On the board beside the choices, where a piece can be moved.
  await expect(frame).toHaveAttribute('data-board', 'wood');
  await expect(main.locator('coords:visible')).toHaveCount(2);
  await click('b3');
  await expect(main.locator('square.move-dest')).not.toHaveCount(0);
  await main.getByTestId('board-colors').getByRole('button', { name: 'Green' }).click();
  await main.getByRole('switch', { name: 'Letters and numbers' }).uncheck();
  await main.getByRole('switch', { name: 'Dots on possible moves' }).uncheck();
  const looksAsChosen = async () => {
    await expect(frame).toHaveAttribute('data-board', 'green');
    await expect(main.locator('coords:visible')).toHaveCount(0);
    await expect(main.locator('square.selected')).toHaveCount(1);
    await expect(main.locator('square.move-dest')).toHaveCount(0);
  };
  await looksAsChosen();
  // The position is a mate in two that Paul Morphy played.
  await click('b8');
  await expect(preview).toContainText('Now finish it.');
  await click('d1');
  await click('d8');
  await expect(preview).toContainText('Checkmate.');

  await page.goto('/#/puzzles');
  await page.reload();
  // First the board, because it plays the opponent's last move before it takes a click.
  await expect(main.locator('cg-board')).toBeVisible();
  await expect(main.getByTestId('puzzle')).toHaveAttribute('data-status', 'solving');
  await click('h5');
  await looksAsChosen();
});

test('an account: other devices, a new password, and deleting it', async ({ page, request }) => {
  await load(page, backup('tester'));
  const { main, account } = settings(page);
  await signUp(page, 'settings1@example.com');
  await expect(account).toContainText('Account created. Saved 2 games to your account.');
  const others = main.getByTestId('other-devices');
  await expect(others).toContainText('This is the only browser where you are logged in.');

  // The same account, open on a phone.
  const phone = await request.post(`${API}/auth/login`, {
    headers: { origin: 'http://localhost:5173' },
    data: { email: 'settings1@example.com', password: PASSWORD },
  });
  expect(phone.ok()).toBe(true);
  await page.reload();
  await expect(others).toContainText('open in one other browser');
  await others.getByRole('button', { name: 'Log out everywhere else' }).click();
  await expect(others.getByRole('status')).toHaveText('Logged out everywhere else.');
  expect((await request.get(`${API}/auth/me`)).status()).toBe(401);

  // What went wrong stands beside the button that was pressed.
  const password = main.getByTestId('password');
  await password.getByRole('button', { name: 'Change password' }).click();
  await password.getByLabel('Current password').fill('not the right one');
  await password.getByLabel(/^New password/).fill('another horse battery');
  await password.getByRole('button', { name: 'Save password' }).click();
  await expect(password.getByRole('status')).toHaveText('Your current password is wrong');
  await password.getByLabel('Current password').fill(PASSWORD);
  await password.getByRole('button', { name: 'Save password' }).click();
  await expect(password.getByRole('status')).toHaveText('Password saved.');

  // Deleting asks first, can be left with Escape, and wants the password (D-543).
  const row = main.getByTestId('delete-account');
  const open = row.getByRole('button', { name: 'Delete my account' });
  await open.click();
  await expect(row.getByLabel('Type your password to confirm')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  await open.click();
  const sure = row.getByRole('button', { name: 'Delete for good' });
  await expect(sure).toBeDisabled();
  await page.keyboard.type('not the right one');
  await sure.click();
  await expect(row.getByRole('status')).toContainText('Your current password is wrong');
  await row.getByLabel('Type your password to confirm').fill('another horse battery');
  await sure.click();
  await expect(account).toContainText('Your account is deleted.');
  await expect(account.getByLabel('Email')).toHaveValue('');

  // What is in this browser stayed, and the next account gets all of it.
  await signUp(page, 'settings2@example.com');
  await expect(account).toContainText('Account created. Saved 2 games to your account.');
});

test('another account in the same browser, no connection, and a login that ended', async ({
  page,
}) => {
  await load(page, backup('tester'));
  const { main, account } = settings(page);
  await signUp(page, 'settings3@example.com');
  await expect(account).toContainText('Saved 2 games');
  await account.getByRole('button', { name: 'Log out' }).click();
  await expect(account).toContainText('Logged out.');

  // Nobody but the player knows if these games belong in the second account too (D-344).
  await signUp(page, 'settings4@example.com');
  const question = main.getByTestId('other-login');
  await expect(question).toContainText('while you were logged in as settings3@example.com');
  await expect(main.getByTestId('sync-details')).toContainText('is not in this account');
  await question.getByRole('button', { name: 'Add them to this account' }).click();
  await expect(account).toContainText('Added. Saved 2 games to your account.');
  await expect(question).toHaveCount(0);

  // Without the server nobody is logged out, so there is no login form.
  await page.route('**/api/**', (route) => route.abort());
  await page.reload();
  const unreachable = main.getByTestId('unreachable');
  await expect(unreachable).toContainText('You are still logged in as settings4@example.com');
  await expect(account.getByLabel('Email')).toHaveCount(0);
  const again = unreachable.getByRole('button', { name: 'Try again' });
  await again.click();
  await expect(unreachable.getByRole('status')).toHaveText('Still no answer.');
  await page.unroute('**/api/**');
  await again.click();
  await expect(account).toContainText('Logged in as settings4@example.com');

  // The login ends somewhere else while the app is open: that is said, with a way back in.
  await page.context().clearCookies();
  await page.goto('/#/puzzles');
  await page.goto('/#/settings');
  await expect(account).toContainText('Your login has ended.');
  await expect(account.getByLabel('Email')).toHaveValue('settings4@example.com');
  await account.getByLabel(/^Password/).fill(PASSWORD);
  await account.getByRole('button', { name: 'Log in' }).click();
  await expect(account).toContainText('Logged in as settings4@example.com');
});

test('taking out one Chess.com account, then everything', async ({ page }) => {
  await load(page, backup('knight', 'bishop'));
  const { main, account } = settings(page);
  await signUp(page, 'settings5@example.com');
  await expect(account).toContainText('Saved 4 games');
  /** The Chess.com accounts and puzzles the server has for this login. */
  const onServer = async () => {
    const res = await page.request.get(`${API}/sync/changes`);
    const { accounts, mistakes } = (await res.json()) as {
      accounts: { username: string }[];
      mistakes: object[];
    };
    return [accounts.map((a) => a.username).sort(), mistakes.length];
  };
  expect(await onServer()).toEqual([['bishop', 'knight'], 4]);

  await main.getByRole('button', { name: 'Remove knight' }).click();
  const question = main.getByRole('group', { name: 'Remove knight?' });
  await expect(question).toContainText('2 games, their analysis and 2 puzzles');
  await question.getByRole('button', { name: 'Remove it' }).click();
  await expect(main.getByText('Removed knight and its games.')).toBeVisible();
  await expect(main.getByRole('button', { name: 'Remove knight' })).toHaveCount(0);
  // The tries stay: the level and the streak are counted from them.
  expect(await rows(page)).toEqual({
    accounts: 1,
    games: 2,
    analyses: 2,
    mistakes: 2,
    attempts: 2,
  });
  expect(await onServer()).toEqual([['bishop'], 2]);

  // Clearing logs out first: the next visit would bring everything back (D-345).
  await main.getByTestId('theme').getByRole('button', { name: 'Dark' }).click();
  await main.getByTestId('clear').getByRole('button', { name: 'Clear this browser' }).click();
  await main.getByRole('button', { name: 'Clear everything' }).click();
  await expect(main.getByTestId('try-sample')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(Object.values(await rows(page)).every((n) => n === 0)).toBe(true);
  expect((await page.request.get(`${API}/auth/me`)).status()).toBe(401);
  await openPage(page, 'Settings');
  await expect(account.getByLabel('Email')).toHaveValue('');
});
