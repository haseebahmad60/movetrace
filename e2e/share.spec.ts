import { expect, test, type Page } from '@playwright/test';
import { month } from './chesscom';

// A game shared from another app, or pasted as a link (D-613). The phone's share list can't be
// clicked in a test, so the test opens the address that it opens.

test.use({ viewport: { width: 393, height: 780 }, hasTouch: true, isMobile: true });

const { games } = JSON.parse(month) as { games: { url: string; end_time: number }[] };
const today = Math.max(...games.map((g) => g.end_time)) * 1000 + 60_000;
const share = (text: string) => `/?shared-text=${encodeURIComponent(text)}`;

/** Chess.com with the games that `played` gives now. */
async function chessCom(page: Page, played: () => unknown[]) {
  await page.route('https://api.chess.com/**', (route) => {
    const url = route.request().url();
    return route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: url.endsWith('/games/archives')
        ? { archives: [url.replace('/archives', '/2026/11')] }
        : { games: played() },
    });
  });
}

test('a shared game is imported and its review opens', async ({ page }) => {
  let played = games.slice(0, 2);
  await chessCom(page, () => played);
  await page.clock.setFixedTime(today);
  const main = page.getByRole('main');

  // Before the first import: what to do first.
  await page.goto(share(games[2]!.url));
  await main.getByRole('link', { name: 'Import your games' }).click();
  await main.getByPlaceholder('username').fill('haseebatchess');
  await main.getByRole('button', { name: 'Import all games' }).click();
  await expect(main.getByRole('status')).toContainText('Done. 2 new games');

  // Played a minute ago, and Chess.com doesn't have it yet.
  await page.goto(share(`I won! ${games[2]!.url}`));
  await expect(main.getByRole('status')).toHaveText(
    'This game is not in the games of haseebatchess.',
  );
  expect(new URL(page.url()).search).toBe('');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/open-missing.png` });

  played = games.slice(0, 3);
  await main.getByRole('button', { name: 'Try again' }).click();
  const id = games[2]!.url.split('/').pop()!;
  await expect(page).toHaveURL(new RegExp(`#/review\\?game=chesscom(:|%3A)${id}$`));
  await expect(main.getByRole('heading', { name: 'Game review' })).toBeVisible();

  // Pasted on the Games page. Back skips the page in between.
  await page.goto('/#/games');
  const byLink = main.getByRole('button', { name: 'Open by link' });
  await byLink.click();
  const field = main.getByLabel('Link of a Chess.com game');
  await expect(field).toBeFocused();
  await field.fill(games[0]!.url);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/open-games.png` });
  await main.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(games[0]!.url.split('/').pop()!));
  await expect(page).toHaveURL(/#\/review/);
  await page.goBack();
  await expect(byLink).toBeVisible();
});

test('something without a game says so', async ({ page }) => {
  await page.goto(share('<b>hello</b>'));
  const main = page.getByRole('main');
  await expect(main.locator('blockquote')).toHaveText('<b>hello</b>');
  await expect(main.getByLabel('Link of a Chess.com game')).toBeVisible();
});
