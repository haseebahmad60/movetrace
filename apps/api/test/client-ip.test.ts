import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import { clientIp } from '../src/app';

const SECRET = 'a-long-shared-secret';

describe('clientIp', () => {
  const app = Fastify();
  app.get('/ip', async (req) => ({
    withSecret: clientIp(req, SECRET),
    withoutSecret: clientIp(req, undefined),
  }));
  beforeAll(() => app.ready());
  afterAll(() => app.close());

  const ask = (headers: Record<string, string>) =>
    app.inject({ url: '/ip', headers, remoteAddress: '10.0.0.1' }).then((r) => r.json());

  it('uses x-client-ip when the proxy secret matches', async () => {
    const r = await ask({ 'x-proxy-secret': SECRET, 'x-client-ip': '203.0.113.7' });
    expect(r.withSecret).toBe('203.0.113.7');
  });

  it('ignores x-client-ip with a wrong or missing secret', async () => {
    expect((await ask({ 'x-proxy-secret': 'wrong', 'x-client-ip': '1.2.3.4' })).withSecret).toBe(
      '10.0.0.1',
    );
    expect((await ask({ 'x-client-ip': '1.2.3.4' })).withSecret).toBe('10.0.0.1');
  });

  it('ignores the headers when no secret is configured', async () => {
    const r = await ask({ 'x-proxy-secret': SECRET, 'x-client-ip': '1.2.3.4' });
    expect(r.withoutSecret).toBe('10.0.0.1');
  });
});
