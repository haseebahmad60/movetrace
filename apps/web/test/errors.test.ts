import * as Sentry from '@sentry/browser';
import { HttpError } from '@movetrace/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/account/api';
import { fromExtension, isExpected, sentryOptions } from '../src/errors';
import { LichessError } from '../src/openings/lichess';

afterEach(() => vi.unstubAllGlobals());

describe('error reports (D-200)', () => {
  it('leave out names, games, addresses and the IP address', async () => {
    vi.stubGlobal('navigator', { userAgent: 'TestBrowser/1' });
    vi.stubGlobal('__RELEASE__', 'abc123');
    const sent: string[] = [];
    Sentry.init({
      ...sentryOptions(async () => ['MagnusFan']),
      transport: () => ({
        send: async (envelope) => {
          sent.push(JSON.stringify(envelope));
          return {};
        },
        flush: async () => true,
      }),
    });
    Sentry.setUser({ email: 'anna@example.com', ip_address: '1.2.3.4' });
    Sentry.addBreadcrumb({ message: 'https://api.chess.com/pub/player/magnusfan' });
    Sentry.captureException(
      new Error('magnusfan: HTTP 500 for https://api.chess.com/pub/player/magnusfan/games'),
      { tags: { page: 'import', where: 'Import' }, extra: { game: 'secret-pgn' } },
    );
    await Sentry.flush(1000);

    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('[player]: HTTP 500 for [link]');
    expect(sent[0]).toContain('"page":"import"');
    expect(sent[0]).toContain('abc123');
    expect(sent[0]).toContain('TestBrowser/1');
    expect(sent[0]).toContain('"infer_ip":"never"');
    expect(sent[0]).toContain('"user":{"geo":{}}');
    expect(sent[0]).not.toMatch(/magnusfan|anna|1\.2\.3\.4|secret-pgn|chess\.com/i);
  });

  it('skip what the app already explains', () => {
    for (const err of [
      new HttpError(404, 'x'),
      new LichessError('slow down'),
      new TypeError('Failed to fetch'),
      new Error('The engine was stopped'),
      new DOMException('stop', 'AbortError'),
    ])
      expect(isExpected(err, true)).toBe(true);
  });

  it('keep real problems', () => {
    for (const err of [
      new HttpError(500, 'x'),
      new ApiError(503, 'The server is starting'),
      new TypeError("Cannot read properties of undefined (reading 'x')"),
      new Error('The engine crashed'),
    ])
      expect(isExpected(err, true)).toBe(false);
    const load = new TypeError('Failed to fetch dynamically imported module: /assets/a.js');
    expect(isExpected(load, true)).toBe(false);
    expect(isExpected(load, false)).toBe(true);
  });

  it('skip errors from browser extensions', () => {
    const at = (filename: string) => ({
      type: undefined,
      exception: { values: [{ stacktrace: { frames: [{ filename }] } }] },
    });
    expect(fromExtension(at('chrome-extension://abc/x.js'))).toBe(true);
    expect(fromExtension(at('https://movetrace-54w.pages.dev/assets/x.js'))).toBe(false);
  });
});
