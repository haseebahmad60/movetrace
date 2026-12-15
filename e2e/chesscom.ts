import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Chess.com blocks headless browsers, so the tests answer its API from a saved month
// of real games (the same fixture the core tests use; opponents are anonymized).
const month = readFileSync(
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
