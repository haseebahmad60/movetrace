import { expect, test, type Page } from '@playwright/test';
import { openPage } from './nav';

/** `count` games of one player, so the Games page is a long list. */
async function addGames(page: Page, count: number) {
  await page.goto('/');
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(async (count) => {
    const open = indexedDB.open('movetrace');
    const db: IDBDatabase = await new Promise((r) => (open.onsuccess = () => r(open.result)));
    const tx = db.transaction('games', 'readwrite');
    for (let i = 0; i < count; i++)
      tx.objectStore('games').put({
        id: `chesscom:g${i}`,
        platform: 'chesscom',
        platformGameId: `g${i}`,
        account: 'tester',
        url: 'https://www.chess.com/game/live/1',
        pgn: '1. e4 e5 2. Nf3 Nc6 *',
        playedAt: Date.now() - i * 3_600_000,
        timeClass: 'blitz',
        timeControl: '300',
        color: 'white',
        result: 'draw',
        opponent: `rival-${i}`,
        playerRating: null,
        opponentRating: null,
        openingEco: null,
      });
    await new Promise((r) => (tx.oncomplete = r));
  }, count);
}

const top = (page: Page) => page.evaluate(() => window.scrollY);

test('Back brings a long list back as it was left (D-473)', async ({ page }) => {
  await addGames(page, 420);
  await page.goto('/#/games');
  await page.reload();
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Show 120 more' }).click();
  const link = main.getByRole('link', { name: 'Review the game against rival-400' });
  await link.scrollIntoViewIfNeeded();
  const before = await top(page);
  expect(before).toBeGreaterThan(5_000);

  // A new page starts at its top.
  await link.click();
  await expect(main.getByRole('heading', { name: 'Game review' })).toBeVisible();
  expect(await top(page)).toBe(0);
  await expect(page).toHaveTitle('Game review | Movetrace');

  await page.goBack();
  await expect(page).toHaveTitle('Games | Movetrace');
  await expect(link).toBeInViewport();
  expect(Math.abs((await top(page)) - before)).toBeLessThan(5);

  // Also after a reload, which every update of the app does.
  await page.reload();
  await expect(link).toBeInViewport();

  // A filter is a choice on the same page: no step for Back.
  await main.getByTestId('game-filters').getByLabel('Opponent').fill('rival-7');
  await expect(
    main.getByRole('link', { name: 'Review the game against rival-7', exact: true }),
  ).toBeVisible();
  await page.goForward();
  await expect(main.getByRole('heading', { name: 'Game review' })).toBeVisible();
});

test('on a phone the five groups are at the bottom of the screen (D-472)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await addGames(page, 60);
  await page.goto('/#/games');
  await page.reload();
  const nav = page.getByRole('navigation', { name: 'Pages' });
  const games = nav.getByRole('link', { name: 'Games', exact: true });
  const bar = async () => (await games.boundingBox())!;
  expect((await bar()).y + (await bar()).height).toBeGreaterThan(750);

  // It stays there when the page moves, and covers nothing at the end of the page.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect((await bar()).y + (await bar()).height).toBeGreaterThan(750);
  const footer = (await page.locator('.footer').boundingBox())!;
  expect(footer.y + footer.height).toBeLessThanOrEqual((await bar()).y + 1);

  // A tap on the page you are on goes to its top.
  await games.click();
  await expect.poll(() => top(page)).toBe(0);

  // Every page is one or two taps away, and the menu says where you are.
  for (const name of ['Import', 'Deja vu', 'Clock', 'Settings', 'Home', 'All games']) {
    await openPage(page, name);
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  }
});
