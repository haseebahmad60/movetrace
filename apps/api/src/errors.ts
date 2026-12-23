import type * as Sentry from '@sentry/node';
import type { ErrorEvent as SentryEvent, NodeOptions } from '@sentry/node';
import { redact, ReportLimit } from '@movetrace/core';

/*
 * Error reports (D-200, learn note 52). An unexpected error goes to Sentry with its stack,
 * the route and the version. Never the request, the user or the values of a query.
 *
 * It needs SENTRY_DSN, which only the live API has. Without it errors are only logged.
 */

type Sdk = typeof Sentry;
let sdk: Promise<Sdk> | null = null;
const limit = new ReportLimit(20, 60 * 60_000);
/** A broken report must not hold up the answer to the user for longer than this. */
const SEND_MS = 2_000;

/** What may be logged about an error: the same cleaning as a report. */
export function safeError(err: unknown): {
  type: string;
  message: string;
  stack: string;
  code?: string;
  cause?: ReturnType<typeof safeError>;
} {
  if (!(err instanceof Error)) return { type: typeof err, message: redact(String(err)), stack: '' };
  const { code } = err as { code?: unknown };
  // The stack starts by repeating the message, so keep only its "at ..." lines.
  const stack = (err.stack ?? '').split('\n').filter((l) => /^\s+at /.test(l));
  return {
    type: err.name,
    message: redact(err.message),
    stack: stack.join('\n'),
    ...(typeof code === 'string' && { code }),
    ...(err.cause !== undefined && { cause: safeError(err.cause) }),
  };
}

/** Builds the report from nothing but the fields listed here, whatever the SDK collected. */
export function cleanEvent(event: SentryEvent): SentryEvent {
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    environment: event.environment,
    release: event.release,
    sdk: { ...event.sdk, settings: { infer_ip: 'never' } },
    tags: { where: event.tags?.where },
    exception: {
      values: event.exception?.values?.map((v) => ({
        type: v.type,
        value: v.value === undefined ? undefined : redact(v.value),
        mechanism: v.mechanism && { type: v.mechanism.type, handled: v.mechanism.handled },
        stacktrace: {
          frames: v.stacktrace?.frames?.map((f) => ({
            filename: f.filename,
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

export function sentryOptions(s: Pick<Sdk, 'linkedErrorsIntegration'>, dsn: string): NodeOptions {
  return {
    dsn,
    release: process.env.VERCEL_GIT_COMMIT_SHA,
    environment: 'production',
    // No automatic extras. Linked errors adds the cause: what Postgres said about a query.
    defaultIntegrations: false,
    integrations: [s.linkedErrorsIntegration()],
    maxBreadcrumbs: 0,
    beforeSend: cleanEvent,
  };
}

/** Loaded at the first error, so it adds nothing to the start of a healthy API. */
function loadSdk(dsn: string): Promise<Sdk> {
  sdk ??= import('@sentry/node').then((s) => {
    s.init(sentryOptions(s, dsn));
    return s;
  });
  return sdk;
}

/** Sends an unexpected error to Sentry. Never throws. `where` names a route or a step. */
export async function reportError(err: unknown, where: string): Promise<void> {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;
  try {
    const error = err instanceof Error ? err : new Error(String(err));
    if (!limit.allow(`${where}|${redact(error.message)}`, Date.now())) return;
    const s = await loadSdk(dsn);
    s.captureException(error, { tags: { where } });
    await s.flush(SEND_MS);
  } catch (failure) {
    console.error('The error report could not be sent', safeError(failure));
  }
}
