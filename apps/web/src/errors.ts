import type { BrowserOptions, ErrorEvent as SentryEvent } from '@sentry/browser';
import { HttpError, redact, ReportLimit } from '@movetrace/core';
import { db } from './data/db';
import { LichessError } from './openings/lichess';
import { parseHash } from './ui/nav';
import type * as Sentry from './sentry';

/*
 * Error reports (D-200, learn note 52). When something breaks for a player, Sentry gets the
 * error, the place in the code, the page's name, the app version and the browser. Never an
 * email, a username, a game or an IP address.
 *
 * Reports are sent only from the live site: not in development, tests, previews or forks.
 */

const LIVE_HOST = 'movetrace-54w.pages.dev';
/** Says where reports go. It is public by design: it can only send, not read. */
const DSN =
  'https://1acb08230cba4f2863269421403cbcc7@o4512651057627136.ingest.us.sentry.io/4512651074273280';

/** The version of the app, filled in by vite.config.ts. */
declare const __RELEASE__: string;
/** Changes with every update. Not filled in outside a build. */
export const release = () => (typeof __RELEASE__ === 'undefined' ? 'dev' : __RELEASE__);

type Sdk = typeof Sentry;
let sdk: Promise<Sdk> | null = null;

const limit = new ReportLimit(10, 60 * 60_000);
const RELOAD_KEY = 'movetrace:reload-reason';
/** True once the page is about to reload itself: the report is sent after the reload. */
let leaving = false;

const live = () => import.meta.env.PROD && location.hostname === LIVE_HOST;

/** Problems the app already explains to the player, and that no code change would fix. */
export function isExpected(err: unknown, online = navigator.onLine): boolean {
  if (err instanceof LichessError) return true;
  if (err instanceof HttpError) return err.status === 404 || err.status === 429;
  if (err instanceof Error && err.name === 'AbortError') return true;
  const message = err instanceof Error ? err.message : String(err);
  // A part of the app that didn't load is news, unless the player is offline.
  if (/module|unable to preload/i.test(message)) return !online;
  // An engine we stopped ourselves, the browser's own words for "no connection", and two
  // harmless browser notices.
  return /^(the engine was stopped|failed to fetch|load failed|networkerror|ResizeObserver loop|script error)/i.test(
    message,
  );
}

/**
 * Builds the report from nothing but the fields listed here. Whatever else the SDK
 * collects, now or in a later version, is left out.
 */
export function cleanEvent(event: SentryEvent, names: readonly string[], ua: string): SentryEvent {
  const ownFile = (f: string | undefined) => f?.replace(/[?#].*$/, '');
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    environment: event.environment,
    release: event.release,
    // infer_ip "never" tells Sentry not to add the sender's IP address.
    sdk: { ...event.sdk, settings: { infer_ip: 'never' } },
    // Even then Sentry looks up the city of the address the report came from, unless the
    // report already has a place. An empty one stops it (tested on Dec 23, D-200).
    user: { geo: {} },
    tags: { page: event.tags?.page, where: event.tags?.where },
    request: { headers: { 'User-Agent': ua } },
    exception: {
      values: event.exception?.values?.map((v) => ({
        type: v.type,
        value: v.value === undefined ? undefined : redact(v.value, names),
        mechanism: v.mechanism && { type: v.mechanism.type, handled: v.mechanism.handled },
        stacktrace: {
          frames: v.stacktrace?.frames?.map((f) => ({
            filename: ownFile(f.filename),
            function: f.function,
            lineno: f.lineno,
            colno: f.colno,
            in_app: f.in_app,
          })),
        },
      })),
    },
  };
}

/** Errors from the player's browser extensions are not ours. */
export function fromExtension(event: SentryEvent): boolean {
  const frames = event.exception?.values?.flatMap((v) => v.stacktrace?.frames ?? []) ?? [];
  return frames.some((f) => /^(chrome|moz|safari-web)-extension:/.test(f.filename ?? ''));
}

export function sentryOptions(names: () => Promise<string[]>): BrowserOptions {
  return {
    dsn: DSN,
    release: release(),
    environment: 'production',
    // No automatic extras: no breadcrumbs (they hold addresses and clicks), no sessions.
    defaultIntegrations: false,
    maxBreadcrumbs: 0,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
    },
    beforeSend: async (event) =>
      fromExtension(event) ? null : cleanEvent(event, await names(), navigator.userAgent),
  };
}

/** Loaded after the first screen, so it never makes a page slower. */
function loadSdk(): Promise<Sdk> {
  sdk ??= import('./sentry').then((s) => {
    s.init(
      sentryOptions(() =>
        db.accounts.toArray().then(
          (all) => all.map((a) => a.username),
          () => [],
        ),
      ),
    );
    return s;
  });
  return sdk;
}

/** In a worker: who gets the reports instead. The page has what a report needs. */
let forward: ((err: unknown, where: string) => void) | null = null;
export function forwardReports(to: (err: unknown, where: string) => void) {
  forward = to;
}

/**
 * Tells the console, and on the live site also Sentry. `where` is a fixed text that names
 * the place in the app, never anything about the player.
 */
export function reportError(err: unknown, where: string): void {
  if (forward) return forward(err, where);
  console.error(`${where}:`, err);
  if (!live() || leaving || isExpected(err)) return;
  const error = err instanceof Error ? err : new Error(String(err));
  if (!limit.allow(`${where}|${error.message}`, Date.now())) return;
  const { page } = parseHash(location.hash);
  loadSdk()
    .then((s) => s.captureException(error, { tags: { page, where } }))
    .catch(() => {
      // An ad blocker or a lost connection: the app works without reports. Try again later.
      sdk = null;
    });
}

/** Before the page reloads itself after an update (D-195): remember why. */
export function reportAfterReload(err: unknown): void {
  leaving = true;
  try {
    sessionStorage.setItem(RELOAD_KEY, err instanceof Error ? err.message : String(err));
  } catch {
    // No sessionStorage: this report is lost.
  }
}

/** Errors nobody caught, and the reason of a reload that just happened. */
export function watchErrors(): void {
  try {
    // The app started, so the retries in index.html begin at zero again (D-202).
    sessionStorage.removeItem('movetrace:start-tries');
  } catch {
    // No sessionStorage: index.html doesn't retry either.
  }
  window.addEventListener('error', (e) => reportError(e.error ?? e.message, 'Uncaught error'));
  window.addEventListener('unhandledrejection', (e) =>
    reportError(e.reason, 'Unhandled rejection'),
  );
  if (!live()) return;
  setTimeout(() => {
    let reason: string | null = null;
    try {
      reason = sessionStorage.getItem(RELOAD_KEY);
      sessionStorage.removeItem(RELOAD_KEY);
    } catch {
      // Same as above.
    }
    if (reason !== null) reportError(new Error(reason), 'Reloaded after a failed load');
    else loadSdk().catch(() => (sdk = null));
  }, 3_000);
}
