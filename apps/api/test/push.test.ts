import { createECDH, createPublicKey, verify } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { encrypt, isPublicKey, isPushAddress, pushFrom } from '../src/push';

/* Messages to a closed browser (D-615). */

/** The example in RFC 8291, section 5 and appendix A. */
const RFC = {
  text: 'When I grow up, I want to be a watermelon',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  ourPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};
const bytes = (text: string) => Buffer.from(text, 'base64url');

describe('locking a message', () => {
  it('gives exactly the bytes of the example in the standard', () => {
    const own = createECDH('prime256v1');
    own.setPrivateKey(bytes(RFC.ourPrivate));
    expect(encrypt(RFC.text, RFC, own, bytes(RFC.salt)).toString('base64url')).toBe(RFC.body);
  });

  it('gives other bytes every time', () => {
    expect(encrypt('same', RFC)).not.toEqual(encrypt('same', RFC));
  });
});

describe('what a browser sends us', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc:def',
    'https://jmt17.google.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/abc',
    'https://wns2-par02p.notify.windows.com/w/?token=abc',
  ])('may be the address %s', (address) => {
    expect(isPushAddress(address)).toBe(true);
  });

  it.each([
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com:8443/fcm/send/abc',
    'https://fcm.googleapis.com@evil.example/abc',
    'https://user:secret@fcm.googleapis.com/abc',
    'https://fcm.googleapis.com.evil.example/abc',
    'https://evil.example/?x=fcm.googleapis.com',
    'https://evilpush.apple.com/abc',
    'https://notify.windows.com/abc',
    'https://127.0.0.1/abc',
    'https://[::1]/abc',
    'https://169.254.169.254/latest/meta-data',
    'https://localhost/health',
    'file:///etc/passwd',
    'not an address',
  ])('can not make our server call %s', (address) => {
    expect(isPushAddress(address)).toBe(false);
  });

  it('must be a real public key', () => {
    expect(isPublicKey(RFC.p256dh)).toBe(true);
    // Right length, but no point on the curve.
    expect(isPublicKey(Buffer.alloc(65, 4).toString('base64url'))).toBe(false);
    expect(isPublicKey(RFC.p256dh.slice(0, 40))).toBe(false);
    expect(isPublicKey('')).toBe(false);
  });
});

describe('sending', () => {
  afterEach(() => vi.restoreAllMocks());
  const to = { ...RFC, endpoint: 'https://fcm.googleapis.com/fcm/send/abc' };
  const message = { title: 'Hello', body: 'There' };
  const answer = (status: number) =>
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status }));

  it('signs the request for this one server, with a key made from the secret', async () => {
    const push = pushFrom('https://site.test', 'a-long-shared-secret');
    expect(pushFrom('https://site.test', 'a-long-shared-secret').publicKey).toBe(push.publicKey);
    expect(pushFrom('https://site.test', 'another-secret-here').publicKey).not.toBe(push.publicKey);
    expect(isPublicKey(push.publicKey)).toBe(true);

    const fetched = answer(201);
    expect(await push.send(to, message)).toBe(true);
    const [url, init] = fetched.mock.calls[0]!;
    expect(url).toBe(to.endpoint);
    expect(init).toMatchObject({ method: 'POST', redirect: 'error' });
    const headers = init!.headers as Record<string, string>;
    expect(headers).toMatchObject({ ttl: '10800', 'content-encoding': 'aes128gcm' });
    // Nobody on the way can read it.
    expect(Buffer.from(init!.body as Uint8Array).toString('latin1')).not.toContain('Hello');

    const [, token, key] = /^vapid t=(\S+), k=(\S+)$/.exec(headers.authorization!)!;
    expect(key).toBe(push.publicKey);
    const [head, claims, signature] = token!.split('.') as [string, string, string];
    const point = bytes(key!);
    const jwk = {
      kty: 'EC',
      crv: 'P-256',
      x: point.subarray(1, 33).toString('base64url'),
      y: point.subarray(33).toString('base64url'),
    };
    const signed = verify(
      'sha256',
      Buffer.from(`${head}.${claims}`),
      { key: createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' },
      bytes(signature),
    );
    expect(signed).toBe(true);
    expect(JSON.parse(bytes(head).toString())).toEqual({ typ: 'JWT', alg: 'ES256' });
    const { aud, sub, exp } = JSON.parse(bytes(claims).toString());
    expect([aud, sub]).toEqual(['https://fcm.googleapis.com', 'https://site.test']);
    // The standard allows a day at most.
    expect(exp - Date.now() / 1000).toBeLessThan(24 * 3600);
    expect(exp - Date.now() / 1000).toBeGreaterThan(3600);
  });

  it('tells a browser that is gone from a server with a problem', async () => {
    const push = pushFrom('https://site.test');
    for (const status of [404, 410]) {
      answer(status);
      expect(await push.send(to, message)).toBe(false);
    }
    answer(500);
    await expect(push.send(to, message)).rejects.toThrow(
      'fcm.googleapis.com refused a message: 500',
    );
  });
});
