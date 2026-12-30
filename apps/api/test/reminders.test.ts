import { createDecipheriv, createECDH, createHash, hkdfSync } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb } from '../src/db/client';
import { reminders, sessions } from '../src/db/schema';
import type { Message, Push, Subscription } from '../src/push';
import handler from '../src/remind';
import { MAX_UNANSWERED, sendReminders } from '../src/reminders';
import vercel from '../vercel.json';
import { createTestApp, ORIGIN, signUp } from './helpers';

/* One reminder a day (D-615). */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** 18:00 in Karachi, which is 13:00 in London. */
const T0 = Date.UTC(2026, 10, 10, 13);

let t: Awaited<ReturnType<typeof createTestApp>>;
let cookie: string;
let n = 0;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());
beforeEach(async () => {
  await t.db.delete(reminders);
  ({ cookie } = await signUp(t.app, `player${n++}@example.com`));
});
afterEach(() => vi.restoreAllMocks());

const send = (
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  payload?: object,
  who = cookie,
) =>
  t.app.inject({
    method,
    url,
    headers: { origin: ORIGIN, cookie: who },
    // Its own address for each test, or the rate limit counts them together.
    remoteAddress: `203.0.113.${n}`,
    ...(payload && { payload }),
  });

// ---------------------------------------------------------------------------
// The browser.

const browser = createECDH('prime256v1');
browser.generateKeys();
const SECRET = Buffer.alloc(16, 7);
const wish = (more: object = {}) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${n}`,
  p256dh: browser.getPublicKey('base64url'),
  auth: SECRET.toString('base64url'),
  hour: 18,
  timeZone: 'Asia/Karachi',
  account: null,
  ...more,
});
const turnOn = async (more: object = {}, who = cookie) =>
  expect((await send('PUT', '/api/reminder', wish(more), who)).statusCode).toBe(204);

/** Opens a message the way a browser does. */
function open(body: Uint8Array): Message {
  const all = Buffer.from(body);
  const [salt, ours, locked] = [all.subarray(0, 16), all.subarray(21, 86), all.subarray(86)];
  const derive = (key: Buffer, by: Buffer, info: Buffer | string, length: number) =>
    Buffer.from(hkdfSync('sha256', key, by, info, length));
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), browser.getPublicKey(), ours]);
  const secret = derive(browser.computeSecret(ours), SECRET, info, 32);
  const key = derive(secret, salt, 'Content-Encoding: aes128gcm\0', 16);
  const cipher = createDecipheriv(
    'aes-128-gcm',
    key,
    derive(secret, salt, 'Content-Encoding: nonce\0', 12),
  );
  cipher.setAuthTag(locked.subarray(-16));
  const text = Buffer.concat([cipher.update(locked.subarray(0, -16)), cipher.final()]);
  expect(text.at(-1)).toBe(2);
  return JSON.parse(text.subarray(0, -1).toString());
}

describe('turning it on and off', () => {
  const stored = () => t.db.select().from(reminders);

  it('gives the browser the key it should trust', async () => {
    const { key } = (await send('GET', '/api/reminder')).json();
    expect(key).toMatch(/^[\w-]{87}$/);
    expect((await send('GET', '/api/reminder')).json().key).toBe(key);
  });

  it('sends a first message right away, which only that browser can read', async () => {
    const fetched = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 201 }));
    await turnOn({ first: true, account: ' Tester ' });
    const [url, init] = fetched.mock.calls[0]!;
    expect(url).toBe(wish().endpoint);
    expect(open(init!.body as Uint8Array).title).toBe('Your daily reminder is on');
    expect(await stored()).toMatchObject([{ hour: 18, account: 'tester', sentAt: null }]);
    // Another hour, and no second message.
    await turnOn({ hour: 9 });
    expect(await stored()).toMatchObject([{ hour: 9, account: null }]);
    expect(fetched).toHaveBeenCalledTimes(1);
  });

  it('keeps the login alive, or the reminder would end 30 days after it', async () => {
    const ends = async () => {
      const id = createHash('sha256').update(cookie.split('=')[1]!).digest('hex');
      return (await t.db.select().from(sessions).where(eq(sessions.id, id)))[0]!.expiresAt;
    };
    await t.db.update(sessions).set({ expiresAt: new Date(Date.now() + DAY) });
    const res = await send('PUT', '/api/reminder', wish());
    expect((await ends()).getTime()).toBeGreaterThan(Date.now() + 29 * DAY);
    const [renewed] = res.cookies;
    expect(`${renewed!.name}=${renewed!.value}`).toBe(cookie);
    expect(renewed).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/' });
    expect(renewed!.expires!.getTime()).toBeGreaterThan(Date.now() + 29 * DAY);
  });

  it('stays off when the message service refuses', async () => {
    for (const status of [410, 500]) {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status }));
      const res = await send('PUT', '/api/reminder', wish({ first: true }));
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toContain('did not take a first message');
    }
    expect(await stored()).toEqual([]);
  });

  it('refuses what no browser sends, and then calls nobody', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch');
    for (const bad of [
      { endpoint: 'https://169.254.169.254/latest/meta-data' },
      { p256dh: 'x'.repeat(87) },
      { auth: 'short' },
      { hour: 24 },
      { timeZone: 'Moon/Crater' },
      { account: '' },
    ]) {
      const res = await send('PUT', '/api/reminder', wish({ first: true, ...bad }));
      expect([bad, res.statusCode]).toEqual([bad, 400]);
    }
    expect(fetched).not.toHaveBeenCalled();
    expect(await stored()).toEqual([]);
  });

  it('goes with the login: turned off, logged out, or logged out from another device', async () => {
    await turnOn();
    expect((await send('DELETE', '/api/reminder')).statusCode).toBe(204);
    expect(await stored()).toEqual([]);

    await turnOn();
    await send('POST', '/api/auth/logout');
    expect(await stored()).toEqual([]);

    const email = `phone${n}@example.com`;
    const phone = await signUp(t.app, email);
    await turnOn({}, phone.cookie);
    const laptop = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: ORIGIN },
      payload: { email, password: 'correct horse 1' },
    });
    const session = laptop.cookies.find((c) => c.name === 'mt_session')!.value;
    await send('POST', '/api/auth/logout-others', undefined, `mt_session=${session}`);
    expect(await stored()).toEqual([]);
  });

  it('belongs to the last login of a browser', async () => {
    await turnOn({ hour: 9 });
    const other = await signUp(t.app, `other${n}@example.com`);
    await turnOn({ hour: 21 }, other.cookie);
    expect(await stored()).toMatchObject([{ hour: 21 }]);
  });
});

// ---------------------------------------------------------------------------
// The hourly run.

const mistake = (ply: number, more: object = {}) => ({
  ply,
  fenBefore: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
  playedUci: 'g8f6',
  playedSan: 'Nf6',
  bestUci: 'g7g6',
  winBefore: 50,
  winAfter: 0,
  kind: 'blunder',
  phase: 'opening',
  clockSeconds: 580,
  positionKey: `position ${ply}`,
  structureKey: '8/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/8',
  motifs: [],
  ...more,
});
/** Saving must work, or a test below would count something else than it says. */
const save = async (url: string, payload: object) =>
  expect((await send('POST', url, payload)).statusCode).toBe(200);
const upload = (mistakes: object[], username = 'tester', id = '1') =>
  save('/api/sync/games', {
    account: { platform: 'chesscom', username },
    games: [
      {
        platformGameId: id,
        url: `https://www.chess.com/game/live/${id}`,
        playedAt: T0 - 9 * DAY,
        timeControl: '600',
        timeClass: 'rapid',
        color: 'black',
        result: 'loss',
        opponent: 'someone',
        openingEco: null,
        analyzedAt: T0 - 9 * DAY,
        mistakes,
        mistakesComplete: true,
      },
    ],
  });
const review = (ply: number, dueAt: number, more: object = {}) => ({
  puzzleId: `chesscom:1:${ply}`,
  dueAt,
  intervalDays: 1,
  ease: 2.5,
  successStreak: 1,
  retired: false,
  ...more,
});
const attempt = (attemptedAt: number) => ({
  puzzleId: 'chesscom:1:1',
  solved: true,
  secondsTaken: 5,
  attemptedAt,
});
const practice = (reviews: object[], attempts: object[] = []) =>
  save('/api/sync/progress', { reviews, attempts });

describe('the hourly run', () => {
  let sent: { to: Subscription; message: Message }[];
  let answer: boolean | Error;
  const push = {
    publicKey: '',
    send: async (to: Subscription, message: Message) => {
      if (answer instanceof Error) throw answer;
      if (answer) sent.push({ to, message });
      return answer;
    },
  } satisfies Push;
  const run = (at: number) => sendReminders(t.db, push, new Date(at));

  beforeEach(async () => {
    sent = [];
    answer = true;
    await upload([mistake(1), mistake(3), mistake(5)]);
    await practice(
      [review(1, T0 - DAY), review(3, T0 - HOUR), review(5, T0 + 9 * DAY)],
      [attempt(T0 - 2 * DAY)],
    );
  });

  it('sends one a day, from the chosen hour in the time zone of the player', async () => {
    await turnOn();
    await turnOn(
      { endpoint: 'https://web.push.apple.com/london', timeZone: 'Europe/London' },
      (await signUp(t.app, `london${n}@example.com`)).cookie,
    );
    expect(await run(T0 - 1)).toBe(0);
    expect(await run(T0)).toBe(1);
    expect(sent).toMatchObject([
      {
        to: wish(),
        message: {
          title: '2 puzzles are due for review',
          body: 'They come from the mistakes in your own games.',
        },
      },
    ]);
    expect(await run(T0 + HOUR)).toBe(0);
    expect(await run(T0 + DAY)).toBe(1);
  });

  it('makes up for a run that did not happen, but not in the middle of the night', async () => {
    await turnOn();
    expect(await run(T0 + 3 * HOUR)).toBe(0);
    expect(await run(T0 + 2 * HOUR)).toBe(1);
  });

  it('stays quiet when nothing is due, or after practice on any device that day', async () => {
    await turnOn();
    await practice([], [attempt(T0 - 10 * HOUR)]);
    expect(await run(T0)).toBe(0);
    await practice([review(1, T0 + 9 * DAY), review(3, T0 + 9 * DAY)]);
    expect(await run(T0 + DAY)).toBe(0);
    expect(await run(T0 + 9 * DAY)).toBe(1);
  });

  it('counts like the app: one per position, only clear ones, of the account shown', async () => {
    await upload([
      mistake(1),
      mistake(3, { positionKey: 'position 1' }),
      mistake(5, { goodMoves: 4 }),
      mistake(7, { goodMoves: 4 }),
      mistake(9, { goodMoves: 3 }),
    ]);
    await practice([1, 3, 5, 7, 9].map((ply) => review(ply, T0 - HOUR, { retired: ply === 7 })));
    await upload([mistake(1, { positionKey: 'another position' })], 'second', '2');
    await practice([{ ...review(1, T0 - HOUR), puzzleId: 'chesscom:2:1' }]);
    const titles = async (account: string | null, at: number) => {
      await turnOn({ account });
      await run(at);
      return sent.at(-1)!.message.title;
    };
    expect(await titles(null, T0)).toBe('3 puzzles are due for review');
    expect(await titles('tester', T0 + DAY)).toBe('2 puzzles are due for review');
    expect(await titles('second', T0 + 2 * DAY)).toBe('1 puzzle is due for review');
  });

  it('stops when nobody answers, says so before, and goes on after practice', async () => {
    await turnOn();
    for (let day = 0; day < MAX_UNANSWERED + 2; day++) await run(T0 + day * DAY);
    expect(sent).toHaveLength(MAX_UNANSWERED);
    expect(sent.map((s) => s.message.body.includes('last reminder'))).toEqual([false, false, true]);

    await practice([], [attempt(T0 + 6 * DAY)]);
    expect(await run(T0 + 6 * DAY)).toBe(0);
    for (let day = 7; day < 12; day++) await run(T0 + day * DAY);
    expect(sent).toHaveLength(2 * MAX_UNANSWERED);
  });

  it('sends one when two runs meet', async () => {
    await turnOn();
    const both = await Promise.all([run(T0), run(T0)]);
    expect(both.sort()).toEqual([0, 1]);
    expect(sent).toHaveLength(1);
  });

  it('forgets a browser that is gone, and tries again after a problem', async () => {
    await turnOn();
    answer = new Error('fcm.googleapis.com refused a message: 503');
    expect(await run(T0)).toBe(0);
    answer = true;
    expect(await run(T0 + HOUR)).toBe(1);
    expect((await t.db.select().from(reminders))[0]!.unanswered).toBe(1);
    answer = false;
    expect(await run(T0 + DAY)).toBe(0);
    expect(await t.db.select().from(reminders)).toEqual([]);
  });

  it('goes on with the others when one fails, and leaves out a login that has ended', async () => {
    for (const name of ['a', 'b', 'c']) {
      ({ cookie } = await signUp(t.app, `${name}${n}@example.com`));
      await upload([mistake(1)]);
      await practice([review(1, T0 - HOUR)]);
      await turnOn({ endpoint: `https://web.push.apple.com/${name}` });
    }
    const [first] = await t.db
      .select()
      .from(reminders)
      .where(eq(reminders.endpoint, 'https://web.push.apple.com/a'));
    await t.db
      .update(sessions)
      .set({ expiresAt: new Date(T0 - 1) })
      .where(eq(sessions.id, first!.sessionId));
    const flaky: Push = {
      ...push,
      send: (to, message) => {
        if (to.endpoint.endsWith('/b')) throw new Error('broken');
        return push.send(to, message);
      },
    };
    expect(await sendReminders(t.db, flaky, new Date(T0))).toBe(1);
    expect(sent.map((s) => s.to.endpoint)).toEqual(['https://web.push.apple.com/c']);
  });
});

describe('the schedule on Vercel', () => {
  const file = `${vercel.schedules.remind.function}.js` as keyof typeof vercel.functions;
  afterEach(() => vi.unstubAllEnvs());

  it('is the only one who can start it', () => {
    expect(existsSync(new URL(`../${file}`, import.meta.url))).toBe(true);
    // A function with this trigger and no other has no public address.
    expect(vercel.functions[file].experimentalTriggers).toEqual([{ type: 'schedule/v1beta' }]);
  });

  it('hears whether it worked', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'movetrace-remind-'));
    vi.stubEnv('DATABASE_URL', `pglite://${join(dir, 'db')}`);
    const log = vi.spyOn(console, 'log').mockReturnValue();
    const error = vi.spyOn(console, 'error').mockReturnValue();
    const call = async () => {
      const res = { writeHead: vi.fn(() => ({ end: () => {} })) };
      await handler({} as IncomingMessage, res as unknown as ServerResponse);
      return res.writeHead.mock.calls[0];
    };
    // No tables yet.
    expect(await call()).toEqual([500]);
    expect(error).toHaveBeenCalledTimes(1);
    const database = await createDb(process.env.DATABASE_URL!);
    await database.migrate(fileURLToPath(new URL('../drizzle', import.meta.url)));
    await database.close();
    expect(await call()).toEqual([204]);
    expect(log).toHaveBeenCalledWith('Reminders sent: 0');
    await rm(dir, { recursive: true, force: true });
  });
});
