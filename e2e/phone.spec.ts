import { expect, test, type Page } from '@playwright/test';
import { month } from './chesscom';
import { openPage } from './nav';

// An analysis on a phone (D-610, D-611): the screen stays on, a locked phone only pauses it,
// and it goes on after the phone threw the page away.

test.use({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true });

/** The saved month, five times over, so that the analysis is still busy when we look. */
async function manyGames(page: Page) {
  const { games } = JSON.parse(month) as { games: { url: string }[] };
  const more = [0, 1, 2, 3, 4].flatMap((n) => games.map((g) => ({ ...g, url: `${g.url}${n}` })));
  await page.route('https://api.chess.com/**', (route) => {
    const url = route.request().url();
    const list = { archives: [url.replace('/archives', '/2026/11')] };
    return route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: url.endsWith('/games/archives') ? list : { games: more },
    });
  });
}

const done = async (page: Page) =>
  Number(/(\d+)\//.exec(await page.getByTestId('analysis-chip').innerText())![1]);

test('an analysis survives a pause and a closed page, with the screen on', async ({ page }) => {
  await page.addInitScript(() => {
    const locks = { asked: 0, released: 0 };
    Object.assign(window, { locks });
    const request = () => {
      locks.asked++;
      return Promise.resolve({
        released: false,
        release: () => Promise.resolve(void locks.released++),
      });
    };
    Object.defineProperty(navigator, 'wakeLock', { value: { request } });
  });
  const locks = () => page.evaluate(() => (window as unknown as { locks: object }).locks);

  await page.goto('/');
  await manyGames(page);
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Import games' }).click();
  await main.getByPlaceholder('username').fill('haseebatchess');
  await main.getByRole('button', { name: 'Import all games' }).click();
  await main.getByRole('button', { name: 'Analyze now' }).click();
  const chip = page.getByTestId('analysis-chip');
  await expect(chip).toBeVisible();
  await expect.poll(() => done(page), { timeout: 120_000 }).toBeGreaterThan(0);

  // Frozen, as when the phone is locked, and awake again.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
  await new Promise((r) => setTimeout(r, 2000));
  await cdp.send('Page.setWebLifecycleState', { state: 'active' });
  const before = await done(page);
  await expect.poll(() => done(page), { timeout: 120_000 }).toBeGreaterThan(before);

  // Thrown away and opened again: only the games that are left.
  await page.reload();
  await expect(chip).toBeVisible();
  expect(await locks()).toEqual({ asked: 1, released: 0 });
  await openPage(page, 'Games');
  await expect(page.getByTestId('analysis-progress')).toContainText('Your phone pauses this');

  // The chips next to the logo take one row.
  const header = (await page.locator('.header').boundingBox())!;
  expect(header.height).toBeLessThan(60);

  // Stopped by the player: it stays stopped.
  await main.getByRole('button', { name: 'Stop' }).click();
  await expect(chip).toHaveCount(0);
  await expect.poll(locks).toEqual({ asked: 1, released: 1 });
  await page.reload();
  await expect(page.getByTestId('progress-chip')).toBeVisible();
  await expect(chip).toHaveCount(0);
});
