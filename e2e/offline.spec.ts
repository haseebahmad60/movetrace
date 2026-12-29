import { expect, test, type Page } from '@playwright/test';
import { openPage } from './nav';

// The app opens and works without internet once it was open before (D-280).
test.use({ serviceWorkers: 'allow' });

/** The whole set of files is saved, and the worker is in charge of this page. */
const savedForOffline = (page: Page) =>
  expect
    .poll(
      () =>
        page.evaluate(
          async () =>
            !!navigator.serviceWorker.controller && !!(await caches.match('/sw-saved-at')),
        ),
      { timeout: 60_000 },
    )
    .toBe(true);

test('opens, analyzes and trains without internet, also on pages never visited', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await savedForOffline(page);

  await context.setOffline(true);
  await page.reload();
  const main = page.getByRole('main');
  expect(await page.evaluate(() => globalThis.crossOriginIsolated)).toBe(true);
  await main.getByTestId('try-sample').click();
  // 150 games take a moment on a busy computer.
  await expect(main.getByTestId('spot')).toBeVisible({ timeout: 30_000 });
  for (const name of ['Progress', 'Openings', 'Deja vu', 'Settings', 'Puzzles']) {
    await openPage(page, name);
    await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(main.getByTestId('page-error')).toHaveCount(0);
  }
  const puzzle = main.getByTestId('puzzle');
  await expect(puzzle).toHaveAttribute('data-status', 'solving');

  // Back online, the page comes from the site again.
  await context.setOffline(false);
  const [response] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/'),
    page.reload(),
  ]);
  expect(response.ok()).toBe(true);
  await expect(puzzle).toHaveAttribute('data-status', 'solving');
});

test('nothing of the account is kept', async ({ page }) => {
  await page.goto('/');
  await savedForOffline(page);
  await page.evaluate(() => fetch('/api/me').catch(() => undefined));
  const saved = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys())
      for (const r of await (await caches.open(name)).keys()) urls.push(new URL(r.url).pathname);
    return urls;
  });
  expect(saved.some((u) => u.startsWith('/api'))).toBe(false);
  expect(saved).toContain('/engine/stockfish-19-lite-single.wasm');
});
