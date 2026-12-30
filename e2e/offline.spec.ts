import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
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

test('starts from its own copy, and offers a new version when it is here (D-622)', async ({
  page,
  context,
  baseURL,
}) => {
  // A server in front of the site, which gets another version halfway. Playwright's own
  // `route` won't do: with it, Chrome asks for every page as if it was reloaded.
  const asked: string[] = [];
  let newer: Record<string, [type: string, body: string]> = {};
  const server = createServer((request, response) => {
    void (async () => {
      const path = new URL(request.url!, baseURL).pathname;
      asked.push(path);
      if (newer[path]) {
        response.setHeader('Content-Type', newer[path][0]);
        return response.end(newer[path][1]);
      }
      const answer = await fetch(new URL(path, baseURL));
      response.statusCode = answer.status;
      response.setHeader('Content-Type', answer.headers.get('Content-Type') ?? 'text/plain');
      response.end(Buffer.from(await answer.arrayBuffer()));
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const site = `http://localhost:${(server.address() as AddressInfo).port}/`;
  await page.goto(site);
  await savedForOffline(page);

  const worker = (await (await fetch(new URL('/sw.js', baseURL))).text())
    .replace(/^const FILES = \[.*?\];/, 'const FILES = ["/","/assets/newer.js"];')
    .replace(/VERSION = "[^"]+"/, 'VERSION = "newer"');
  const js = 'text/javascript';
  newer = {
    '/': ['text/html', '<body><script type="module" src="/assets/newer.js"></script></body>'],
    '/assets/newer.js': [js, 'document.body.append("The newer version")'],
    '/sw.js': [js, worker],
  };
  asked.length = 0;
  await page.goto('about:blank');
  await page.goto(site);
  // The start shows what is here. It doesn't wait for the site.
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
  // The new version came in meanwhile. It opens when the player wants it to.
  await page.getByTestId('new-version').click({ timeout: 60_000 });
  await expect(page.getByText('The newer version')).toBeVisible();
  expect(asked.indexOf('/sw.js')).toBeLessThan(asked.indexOf('/'));

  // From now on the app starts with that one, also without internet.
  await context.setOffline(true);
  await page.goto('about:blank');
  await page.goto(site);
  await expect(page.getByText('The newer version')).toBeVisible();
  server.close();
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
