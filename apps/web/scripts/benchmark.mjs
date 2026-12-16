// Phase B gate: import a player's rapid games and time the analysis of 100 of them
// in a real (headless) Chromium. Run the built app first:
//   pnpm --filter @movetrace/web build && pnpm --filter @movetrace/web preview
// then:
//   node apps/web/scripts/benchmark.mjs <chess.com username> [games=100] [url]
//
// Chess.com's bot protection blocks headless Chrome. To run anyway, download the
// archives once (archives.json plus one YYYY-MM.json per month) into a folder and set
// CHESSCOM_DIR=<folder>. Requests to api.chess.com are then answered from those files.
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [username = 'haseebatchess', count = '100', url = 'http://localhost:4173/'] =
  process.argv.slice(2);

const browser = await chromium.launch();
const page = await browser.newPage();
if (process.env.CHESSCOM_DIR) {
  const dir = process.env.CHESSCOM_DIR;
  await page.route('https://api.chess.com/**', (route) => {
    const url = route.request().url();
    const m = /\/(\d{4})\/(\d{2})$/.exec(url);
    const file = m ? `${m[1]}-${m[2]}.json` : 'archives.json';
    route.fulfill({
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: readFileSync(join(dir, file), 'utf8'),
    });
  });
}
page.on('console', (m) => m.type() === 'error' && console.log('[page error]', m.text()));
await page.goto(new URL('#/import', url).href);
console.log('crossOriginIsolated:', await page.evaluate(() => globalThis.crossOriginIsolated));
console.log('cores:', await page.evaluate(() => navigator.hardwareConcurrency));

await page.getByPlaceholder('username').fill(username);
await page.getByRole('main').getByRole('button', { name: 'Import' }).click();
await page.getByText(/^Done\./).waitFor({ timeout: 300_000 });
console.log(await page.getByRole('status').innerText());

await page.getByRole('navigation').getByRole('button', { name: 'Games' }).click();
await page.getByLabel('Games to analyze').fill(count);
const t0 = Date.now();
await page.getByRole('button', { name: 'Analyze' }).click();

const progress = page.getByTestId('analysis-progress');
let last = '';
const timer = setInterval(async () => {
  const text = await progress.innerText().catch(() => '');
  if (text !== last) console.log(text.replace(/\s+/g, ' '));
  last = text;
}, 30_000);
await page.getByText(/· done/).waitFor({ timeout: 3_600_000 });
clearInterval(timer);

console.log((await progress.innerText()).replace(/\s+/g, ' '));
console.log(`Wall time: ${((Date.now() - t0) / 60000).toFixed(1)} minutes`);
await browser.close();
