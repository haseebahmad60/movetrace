import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Chess.com blocks headless browsers, so the tests answer its API from a saved month
// of real games (the same fixture the core tests use; opponents are anonymized).
export const month = readFileSync(
  new URL('../packages/core/test/fixtures/chesscom-month.json', import.meta.url),
  'utf8',
);

export async function fakeChessCom(page: Page) {
  await page.route('https://api.chess.com/**', (route) => {
    const url = route.request().url();
    const body = url.endsWith('/games/archives')
      ? JSON.stringify({ archives: [url.replace('/archives', '/2026/11')] })
      : month;
    return route.fulfill({
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body,
    });
  });
}

/** Imports that month from the first page and analyzes its four games with the real engine. */
export async function analyzeMonth(page: Page) {
  await fakeChessCom(page);
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Import games' }).click();
  await main.getByPlaceholder('username').fill('haseebatchess');
  await main.getByRole('button', { name: 'Import all games' }).click();
  await main.getByRole('button', { name: 'Analyze now' }).click();
  await expect(main.getByTestId('games-line')).toContainText('all analyzed', { timeout: 240_000 });
}
