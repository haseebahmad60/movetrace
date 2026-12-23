import * as Sentry from '@sentry/node';
import { describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { strictSsl } from '../src/db/client';
import { safeError, sentryOptions } from '../src/errors';
import { createTestApp } from './helpers';

/** A real failed query, with an email among its values, as Drizzle reports it. */
async function failedQuery() {
  const t = await createTestApp();
  try {
    await t.db.execute(sql`select ${'anna@example.com'}::int`);
    throw new Error('should have failed');
  } catch (err) {
    return err as Error;
  } finally {
    await t.close();
  }
}

describe('error reports (D-200)', () => {
  it('send the error, the route and the cause, but no values', async () => {
    const err = await failedQuery();
    expect(err.message).toContain('anna@example.com');

    const sent: string[] = [];
    Sentry.init({
      ...sentryOptions(Sentry, 'https://key@o0.ingest.us.sentry.io/1'),
      transport: () => ({
        send: async (envelope) => {
          sent.push(JSON.stringify(envelope));
          return {};
        },
        flush: async () => true,
      }),
    });
    Sentry.setUser({ email: 'anna@example.com', ip_address: '1.2.3.4' });
    Sentry.captureException(err, { tags: { where: 'POST /api/auth/login' } });
    await Sentry.flush(1000);

    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('Failed query: select $1::int');
    expect(sent[0]).toContain('POST /api/auth/login');
    expect(sent[0]).toContain('invalid input syntax');
    expect(sent[0]).toContain('"infer_ip":"never"');
    expect(sent[0]).not.toMatch(/anna|1\.2\.3\.4|server_name/);
  });

  it('keep the values out of the logs too', async () => {
    const logged = safeError(await failedQuery());
    expect(logged.message).toBe('Failed query: select $1::int');
    expect(logged.stack).toMatch(/^\s+at /);
    expect(JSON.stringify(logged)).not.toContain('anna');
  });

  it('a crash in a route gives a plain 500 answer', async () => {
    const t = await createTestApp();
    t.app.get('/boom', async () => {
      throw new Error('secret detail');
    });
    const res = await t.app.inject({ method: 'GET', url: '/boom' });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: 'Something went wrong' });
    await t.close();
  });
});

describe('strictSsl (D-201)', () => {
  it('asks for the check the driver already does, and changes nothing else', () => {
    expect(strictSsl('postgres://u:p@h/db?sslmode=require&channel_binding=require')).toBe(
      'postgres://u:p@h/db?sslmode=verify-full&channel_binding=require',
    );
    expect(strictSsl('postgres://u:p@h/db')).toBe('postgres://u:p@h/db');
    expect(strictSsl('postgres://u:p@h/db?sslmode=disable')).toBe(
      'postgres://u:p@h/db?sslmode=disable',
    );
  });
});
