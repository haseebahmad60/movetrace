import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { analyzeMonth, fakeChessCom } from './chesscom';
import { openPage } from './nav';

/*
 * A large account comes back to an empty browser: in pages, with visible progress, and
 * after a broken connection from where it stopped (D-260). Then two devices practice the
 * same puzzle and end up in step (D-261).
 */

const API = 'http://localhost:3000/api';
const headers = { origin: 'http://localhost:5173' };
const PASSWORD = 'correct horse battery';
const FEN = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
const GAMES = 30;
const PER_GAME = 80;
const ATTEMPTS = 1500;

const mistake = (ply: number) => ({
  ply,
  fenBefore: FEN,
  playedUci: 'a2a3',
  playedSan: 'a3',
  bestUci: 'h5f7',
  winBefore: 100,
  winAfter: 50,
  kind: 'missed_win',
  phase: 'opening',
  clockSeconds: 300,
  positionKey: FEN.split(' ').slice(0, 4).join(' '),
  structureKey: '8/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/8',
  motifs: ['missed_mate'],
});

async function seedAccount(request: APIRequestContext, email: string, games: number, per: number) {
  const post = async (path: string, data: object) => {
    const res = await request.post(API + path, { headers, data });
    expect(res.ok(), await res.text()).toBe(true);
  };
  await post('/auth/signup', { email, password: PASSWORD });
  await post('/sync/games', {
    account: { platform: 'chesscom', username: 'tester' },
    games: Array.from({ length: games }, (_, g) => ({
      platformGameId: String(g + 1),
      url: `https://www.chess.com/game/live/${g + 1}`,
      playedAt: Date.UTC(2026, 10, 1),
      timeControl: '600',
      timeClass: 'rapid',
      color: 'white',
      result: 'draw',
      opponent: 'someone',
      openingEco: null,
      analyzedAt: Date.UTC(2026, 10, 2),
      mistakes: Array.from({ length: per }, (_, i) => mistake(i)),
      mistakesComplete: true,
    })),
  });
  return post;
}

async function logIn(page: Page, email: string) {
  await page.goto('/#/settings');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/^Password/).fill(PASSWORD);
  await page.getByRole('main').getByRole('button', { name: 'Log in', exact: true }).click();
}

/** Rows in this browser's database. */
const rows = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<Record<string, number>>((resolve, reject) => {
        const open = indexedDB.open('movetrace');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const names = ['mistakes', 'reviews', 'attempts'];
          const tx = open.result.transaction(names);
          const out: Record<string, number> = {};
          for (const n of names) {
            const count = tx.objectStore(n).count();
            count.onsuccess = () => (out[n] = count.result);
          }
          tx.oncomplete = () => {
            open.result.close();
            resolve(out);
          };
        };
      }),
  );

test('a large account is restored in pages and goes on after a broken connection', async ({
  page,
  request,
}) => {
  const post = await seedAccount(request, 'large@example.com', GAMES, PER_GAME);
  for (let from = 0; from < ATTEMPTS; from += 500)
    await post('/sync/progress', {
      reviews: [],
      attempts: Array.from({ length: 500 }, (_, i) => ({
        puzzleId: `chesscom:${((from + i) % GAMES) + 1}:${i % PER_GAME}`,
        solved: true,
        secondsTaken: 10,
        attemptedAt: Date.UTC(2026, 10, 3) + from + i,
        moves: 1,
        kind: 'missed_win',
        length: 1,
      })),
    });

  // The third page never arrives.
  let asked = 0;
  await page.route('**/api/sync/changes*', async (route) => {
    asked++;
    if (asked === 2) {
      await expect(page.getByTestId('sync-details')).toContainText('1,000 of 3,900');
      await expect(page.getByTestId('sync-chip')).toHaveText('Restoring 25%');
    }
    if (asked >= 3) await route.abort();
    else await route.continue();
  });
  await logIn(page, 'large@example.com');
  await expect(page.getByTestId('sync-details')).toContainText('51% restored');
  expect(await rows(page)).toEqual({ mistakes: 2000, reviews: 0, attempts: 0 });

  // Opening the app again is enough.
  await page.unroute('**/api/sync/changes*');
  const cursors: (string | null)[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/sync/changes'))
      cursors.push(new URL(r.url()).searchParams.get('cursor'));
  });
  await page.reload();
  await expect.poll(() => rows(page)).toEqual({ mistakes: 2400, reviews: 0, attempts: ATTEMPTS });
  await expect(page.getByTestId('sync-chip')).toHaveText('Synced');
  expect(cursors[0]).not.toBeNull();
});

test('two devices that practice the same puzzle end up in step', async ({ browser, request }) => {
  await seedAccount(request, 'two@example.com', 1, 1);
  const laptop = await (await browser.newContext()).newPage();
  const phone = await (await browser.newContext()).newPage();
  for (const device of [laptop, phone]) {
    await logIn(device, 'two@example.com');
    await expect(device.getByText('Got 1 puzzle from your account.')).toBeVisible();
  }

  /** Answers the one puzzle, and says what the schedule looks like after a sync. */
  const practice = async (page: Page, answer: 'solve' | 'miss') => {
    const main = page.getByRole('main');
    await page.goto('/#/puzzles');
    if (answer === 'miss')
      await main.getByRole('button', { name: /show.*(answer|solution)/i }).click();
    else {
      const board = main.locator('cg-board');
      const box = (await board.boundingBox())!;
      const at = (file: number, rank: number) => ({
        x: ((file + 0.5) * box.width) / 8,
        y: ((7 - rank + 0.5) * box.height) / 8,
      });
      await board.click({ position: at(7, 4) });
      await board.click({ position: at(5, 6) });
    }
    await expect.poll(async () => (await rows(page)).attempts).toBeGreaterThan(0);
  };
  const streak = (page: Page) =>
    page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const open = indexedDB.open('movetrace');
          open.onsuccess = () => {
            const get = open.result.transaction('reviews').objectStore('reviews').getAll();
            get.onsuccess = () => {
              open.result.close();
              resolve((get.result[0] as { successStreak: number }).successStreak);
            };
          };
        }),
    );
  const syncNow = async (page: Page) => {
    await page.goto('/#/settings');
    const row = page.getByTestId('sync');
    await row.getByRole('button', { name: 'Sync now' }).click();
    await expect(row.getByRole('status')).toContainText('Synced.');
  };

  // Neither knows of the other: the laptop misses the puzzle, the phone solves it later.
  await laptop.route('**/api/sync/**', (r) => r.abort());
  await phone.route('**/api/sync/**', (r) => r.abort());
  await practice(laptop, 'miss');
  await practice(phone, 'solve');
  expect([await streak(laptop), await streak(phone)]).toEqual([0, 1]);
  await laptop.unroute('**/api/sync/**');
  await phone.unroute('**/api/sync/**');

  await syncNow(phone);
  await syncNow(laptop);
  await syncNow(phone);
  // The miss counts on both, and both have both attempts.
  expect([await streak(laptop), await streak(phone)]).toEqual([0, 0]);
  expect((await rows(laptop)).attempts).toBe(2);
  expect((await rows(phone)).attempts).toBe(2);
});

test('the next device has the puzzles after the login, and the games after one press (D-612, D-630)', async ({
  browser,
}) => {
  const laptop = await (await browser.newContext()).newPage();
  await laptop.goto('/');
  await analyzeMonth(laptop);
  await laptop.goto('/#/settings');
  await laptop.getByRole('button', { name: 'New here? Create an account' }).click();
  await laptop.getByLabel('Email').fill('analyzed@example.com');
  await laptop.getByLabel(/^Password/).fill(PASSWORD);
  await laptop.getByRole('main').getByRole('button', { name: 'Create account' }).click();
  await expect(laptop.getByTestId('sync-chip')).toHaveText('Synced');
  await openPage(laptop, 'Games');
  const accuracies = (page: Page) => page.getByRole('main').locator('tbody tr').allInnerTexts();
  await expect(laptop.getByTestId('games-line')).toHaveText('4 games, all analyzed.');
  const there = await accuracies(laptop);

  const phone = await (await browser.newContext()).newPage();
  const main = phone.getByRole('main');
  // A game analyzed on one device needs no engine on the next.
  await phone.route('**/engine/**', (r) => r.abort());
  await fakeChessCom(phone);
  // Nothing is here yet, so the first page also leads to the login.
  await phone.goto('/');
  await phone.getByRole('link', { name: 'Log in' }).click();
  await expect(main.getByLabel('Email')).toBeInViewport();
  await logIn(phone, 'analyzed@example.com');
  await expect(phone.getByText(/Got \d+ puzzles from your account\./)).toBeVisible();
  const get = main.getByRole('button', { name: 'Import your games' });
  await expect(get).toBeInViewport();

  // The puzzles are here: the page says what to train, not what Movetrace is.
  await openPage(phone, 'Home');
  await expect(main.getByRole('button', { name: 'Start training' })).toBeVisible();
  await expect(main.getByText('How Movetrace works')).toHaveCount(0);
  await expect(phone.getByRole('link', { name: 'Log in' })).toHaveCount(0);
  // Where only the games are missing, the page says so, and the button fetches them.
  await openPage(phone, 'Games');
  await get.click();
  await expect(main.getByText(/^Done\. 4 new games/)).toBeVisible();
  await openPage(phone, 'Games');
  await expect(phone.getByTestId('games-line')).toHaveText('4 games, all analyzed.');
  await expect.poll(() => accuracies(phone)).toEqual(there);
});
