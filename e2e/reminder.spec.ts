import { expect, test } from '@playwright/test';

// The daily reminder (D-615): the switch in Settings, and the message of the service worker. The
// test browser has no message service, so its address is made up, and the server is not asked to
// send anything there. What the server sends is tested in apps/api/test/reminders.test.ts.

test.use({
  // Playwright's usual browser without a window can't show messages. This is the whole Chromium.
  channel: process.env.PW_CHANNEL ?? 'chromium',
  serviceWorkers: 'allow',
  permissions: ['notifications'],
  viewport: { width: 393, height: 780 },
});

/** What this test uses inside the service worker. */
interface InWorker {
  registration: ServiceWorkerRegistration;
  dispatchEvent: (event: Event) => boolean;
  NotificationEvent: new (type: string, init: { notification: Notification }) => Event;
  shown?: boolean;
}

const FEN = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
const DAY = 86_400_000;

/** One puzzle that was solved today, so it comes back tomorrow. */
const backup = () => ({
  format: 'movetrace-backup',
  version: 4,
  exportedAt: Date.now(),
  accounts: [
    {
      id: 'chesscom:tester',
      platform: 'chesscom',
      username: 'tester',
      lastImportedAt: Date.now() - DAY,
    },
  ],
  games: [
    {
      id: 'chesscom:1',
      platform: 'chesscom',
      platformGameId: '1',
      account: 'tester',
      url: 'https://www.chess.com/game/live/1',
      pgn: '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. a3 *',
      playedAt: Date.now() - DAY,
      timeClass: 'rapid',
      timeControl: '600',
      color: 'white',
      result: 'draw',
      opponent: 'someone',
      playerRating: 1200,
      opponentRating: 1200,
      openingEco: null,
    },
  ],
  analyses: [],
  mistakes: [
    {
      id: 'chesscom:1:6',
      gameId: 'chesscom:1',
      ply: 6,
      fenBefore: FEN,
      playedUci: 'a2a3',
      playedSan: 'a3',
      bestUci: 'h5f7',
      winBefore: 100,
      winAfter: 50,
      drop: 50,
      kind: 'missed_win',
      phase: 'opening',
      clockSeconds: 300,
      positionKey: FEN.split(' ').slice(0, 4).join(' '),
      structureKey: '8/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/8',
      motifs: ['missed_mate'],
      goodMoves: 1,
    },
  ],
  attempts: [],
  reviews: [
    {
      puzzleId: 'chesscom:1:6',
      dueAt: Date.now() + DAY,
      intervalDays: 1,
      ease: 2.6,
      successStreak: 1,
      retired: false,
    },
  ],
  settings: [],
});

test('a reminder is turned on, shows itself, leads to the puzzles, and is turned off', async ({
  page,
  context,
}) => {
  const asked: [string, Record<string, unknown> | null][] = [];
  await context.route('**/api/reminder', async (route) => {
    const request = route.request();
    asked.push([request.method(), request.postDataJSON()]);
    await (request.method() === 'GET'
      ? route.fulfill({ json: { key: 'key' } })
      : route.fulfill({ status: 204 }));
  });
  await page.addInitScript(() => {
    let on = false;
    const address = {
      toJSON: () => ({ endpoint: 'https://push.test/1', keys: { p256dh: 'p', auth: 'a' } }),
      unsubscribe: async () => !(on = false),
    } as unknown as PushSubscription;
    PushManager.prototype.getSubscription = async () => (on ? address : null);
    PushManager.prototype.subscribe = async () => {
      on = true;
      return address;
    };
  });
  const main = page.getByRole('main');
  const row = main.getByTestId('reminder');

  await page.goto('/#/settings?section=data');
  await main.getByLabel('Import a backup').setInputFiles({
    name: 'reminder.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup())),
  });
  await main.getByRole('button', { name: "Add what's new" }).click();
  await expect(main.getByTestId('backup')).toContainText('Imported.');

  // The server sends it, so it needs an account.
  await expect(row.getByRole('button')).toHaveCount(0);
  await row.getByRole('link', { name: 'an account' }).click();
  const account = main.getByRole('region', { name: 'Account' });
  await account.getByRole('button', { name: 'New here? Create an account' }).click();
  await account.getByLabel('Email').fill('reminder@example.com');
  await account.getByLabel(/^Password/).fill('correct horse battery');
  await account.getByRole('button', { name: 'Create account' }).click();
  await expect(account).toContainText('Logged in as reminder@example.com');

  // Offered where it helps: when everything is done, and only as long as it is off.
  await page.goto('/#/puzzles');
  await expect(main.getByTestId('all-done')).toContainText('comes back');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/reminder-offer.png` });
  await main.getByRole('link', { name: 'remind you' }).click();
  await expect(row).toBeInViewport();
  await expect(row.getByRole('button', { name: 'Off' })).toHaveAttribute('aria-pressed', 'true');
  await row.getByRole('button', { name: '6 PM' }).click();
  await expect(row.getByRole('status')).toContainText('On. A first message comes right away.');
  await expect(row.getByRole('button', { name: '6 PM' })).toHaveAttribute('aria-pressed', 'true');
  expect(asked.map(([method]) => method)).toEqual(['GET', 'PUT']);
  expect(asked[1]![1]).toMatchObject({ endpoint: 'https://push.test/1', hour: 18, first: true });
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/reminder-on.png` });

  // The browser drops a message from its list when it is asked for the list while the message is
  // on its way to the screen. So wait until it is there.
  const worker = context.serviceWorkers()[0]!;
  await worker.evaluate(() => {
    const me = self as unknown as InWorker;
    const show = me.registration.showNotification.bind(me.registration);
    me.registration.showNotification = async (title, options) => {
      await show(title, options);
      me.shown = true;
    };
  });
  const shown = () => worker.evaluate(() => (self as unknown as InWorker).shown);

  // The message arrives, as the browser would hand it over.
  const cdp = await context.newCDPSession(page);
  const id = new Promise<string>((resolve) =>
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      if (registrations[0]) resolve(registrations[0].registrationId);
    }),
  );
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.deliverPushMessage', {
    origin: new URL(page.url()).origin,
    registrationId: await id,
    data: JSON.stringify({ title: '2 puzzles are due for review', body: 'From your own games.' }),
  });
  const messages = () =>
    page.evaluate(async () => {
      const all = await (await navigator.serviceWorker.ready).getNotifications();
      return all.map((n) => [n.title, n.body]);
    });
  await expect.poll(shown).toBe(true);
  expect(await messages()).toEqual([['2 puzzles are due for review', 'From your own games.']]);

  // A tap on it. Only a real one may bring a window to the front, so this checks where it leads.
  await worker.evaluate(async () => {
    const me = self as unknown as InWorker;
    const [notification] = await me.registration.getNotifications();
    me.dispatchEvent(
      new me.NotificationEvent('notificationclick', { notification: notification! }),
    );
  });
  await expect(page).toHaveURL(/#\/puzzles\?session=repeats$/);
  await expect(main.getByTestId('session-summary')).toContainText('Repeats: nothing waiting');
  await main.getByRole('button', { name: 'Back to puzzles' }).click();
  await expect(main.getByTestId('all-done')).toBeVisible();
  await expect(main.getByRole('link', { name: 'remind you' })).toHaveCount(0);
  expect(await messages()).toEqual([]);

  // Every start tells the server again. Then off.
  await page.goto('/#/settings?section=training');
  await page.reload();
  await expect.poll(() => asked.length).toBe(4);
  expect(asked[3]![1]).toMatchObject({ hour: 18, first: false });
  await row.getByRole('button', { name: 'Off' }).click();
  await expect.poll(() => asked.at(-1)![0]).toBe('DELETE');
  await expect(row.getByRole('button', { name: 'Off' })).toHaveAttribute('aria-pressed', 'true');
});
