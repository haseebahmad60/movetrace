import { expect, test, type Page } from '@playwright/test';

// Movetrace as an installed app (D-600 to D-602). The browser's own install window can't be
// clicked in a test, so its event is made by hand.

const card = (page: Page) => page.getByRole('region', { name: 'Movetrace app' });

test('Chrome finds nothing missing to install the site', async ({ page }) => {
  await page.goto('/');
  const cdp = await page.context().newCDPSession(page);
  const manifest = await cdp.send('Page.getAppManifest');
  expect(manifest.url).toContain('/manifest.webmanifest');
  expect(manifest.errors).toEqual([]);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  // Test windows are private ones, and those never install anything.
  expect(installabilityErrors.map((e) => e.errorId).filter((e) => e !== 'in-incognito')).toEqual(
    [],
  );
});

test('More leads to the install button, and the button opens the browser window', async ({
  page,
}) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Pages' });
  await nav.getByRole('button', { name: 'More' }).click();
  await nav.getByRole('link', { name: /^Install the app/ }).click();
  await expect(card(page).getByRole('heading', { level: 2 })).toBeInViewport();

  // Without the browser's event: where to find it in the menu.
  await expect(card(page)).toContainText('Install page as app');
  const button = card(page).getByRole('button', { name: 'Install' });
  await expect(button).toHaveCount(0);

  await page.evaluate(() => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: async () => {
        document.body.dataset.asked = 'yes';
        window.dispatchEvent(new Event('appinstalled'));
      },
    });
    window.dispatchEvent(event);
  });
  await button.click();
  await expect(page.locator('body')).toHaveAttribute('data-asked', 'yes');
  await expect(card(page)).toContainText('Installed.');
  await expect(button).toHaveCount(0);
});

test('the app itself does not offer to install, and an iPhone says where the games are', async ({
  browser,
}) => {
  const context = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  await page.goto('/#/settings?section=app');
  await expect(card(page)).toContainText('Add to Home Screen');
  await expect(card(page)).toContainText('the app starts without games');
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);

  // Opened from the home screen.
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await page.reload();
  await expect(card(page)).toContainText('This is the app');
  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('link', { name: /^Install the app/ })).toHaveCount(0);
  await expect(page).toHaveTitle('Settings');
  await context.close();
});

test('an app that was open for hours offers the new version, and a reload gets it', async ({
  page,
}) => {
  await page.clock.install();
  await page.goto('/');
  const offer = page.getByTestId('new-version');
  let asked = 0;
  // The newest version is the one that is open: nothing to offer.
  let newest = await page.evaluate(() =>
    JSON.stringify([...document.querySelectorAll('script[src]')].map((s) => s.getAttribute('src'))),
  );
  await page.route('**/sw.js', (route) => {
    asked++;
    return route.fulfill({ body: `const FILES = ${newest};` });
  });
  const back = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));

  // Once after the start (D-622), and then only for a player who comes back after an hour.
  await back();
  expect(asked).toBe(0);
  await page.clock.fastForward('01:01');
  await expect.poll(() => asked).toBe(1);
  await back();
  await page.clock.fastForward('01:01:00');
  await back();
  await expect.poll(() => asked).toBe(2);
  await expect(offer).toHaveCount(0);

  newest = '["/","/assets/index-newer.js"]';
  await page.clock.fastForward('01:01:00');
  await back();
  await expect(offer).toBeVisible();
  expect(asked).toBe(3);
  await offer.click();
  await expect(page.getByRole('main')).toBeVisible();
  await expect(offer).toHaveCount(0);
});
