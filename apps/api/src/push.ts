import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  ECDH,
  hkdfSync,
  randomBytes,
  scryptSync,
  sign,
} from 'node:crypto';

/*
 * Sends a message to a browser that is closed (D-615, learn note 124). Every browser keeps a
 * connection to a server of its maker, and that server gives the page a secret address. We lock
 * the message with the browser's own key, so the maker can't read it (RFC 8291), and sign the
 * request, so only we can use the address (VAPID, RFC 8292).
 */

const CURVE = 'prime256v1';

/** What a page gets from its browser: the address, and the two keys to lock a message with. */
export interface Subscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** What the service worker shows (sw.ts). */
export interface Message {
  title: string;
  body: string;
}

/** Google (Chrome, Brave, Samsung and others), Mozilla, Microsoft and Apple. */
const PUSH_SERVERS =
  /^(?:fcm\.googleapis\.com|jmt17\.google\.com|updates\.push\.services\.mozilla\.com|(?:[\w-]+\.)+notify\.windows\.com|(?:[\w-]+\.)+push\.apple\.com)$/;

/**
 * Is this an address at a browser maker? It comes from the browser, so without this check a
 * stranger could make our server call any address, also ones that only it can reach.
 */
export function isPushAddress(text: string): boolean {
  if (!URL.canParse(text)) return false;
  const { protocol, hostname, port, username, password } = new URL(text);
  return protocol === 'https:' && !port && !username && !password && PUSH_SERVERS.test(hostname);
}

/** Is this a public key, so a point on the curve? */
export function isPublicKey(text: string): boolean {
  try {
    const key = Buffer.from(text, 'base64url');
    return key.length === 65 && !!ECDH.convertKey(key, CURVE);
  } catch {
    return false;
  }
}

const derive = (from: Buffer, salt: Buffer, info: string | Buffer, bytes: number) =>
  Buffer.from(hkdfSync('sha256', from, salt, info, bytes));

/**
 * Locks a text so that only this browser can read it. Each message has a key pair of its own:
 * from our private and the browser's public key comes a secret that the browser works out too,
 * from its private and our public one. `own` and `salt` are only given in the test.
 */
export function encrypt(
  text: string,
  to: Pick<Subscription, 'p256dh' | 'auth'>,
  own = newKeyPair(),
  salt = randomBytes(16),
): Buffer {
  const theirs = Buffer.from(to.p256dh, 'base64url');
  const ours = own.getPublicKey();
  const secret = derive(
    own.computeSecret(theirs),
    Buffer.from(to.auth, 'base64url'),
    Buffer.concat([Buffer.from('WebPush: info\0'), theirs, ours]),
    32,
  );
  const cipher = createCipheriv(
    'aes-128-gcm',
    derive(secret, salt, 'Content-Encoding: aes128gcm\0', 16),
    derive(secret, salt, 'Content-Encoding: nonce\0', 12),
  );
  const locked = Buffer.concat([
    cipher.update(text),
    // Ends the last part. Ours always fits in one.
    cipher.update(Buffer.from([2])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  const partSize = Buffer.alloc(4);
  partSize.writeUInt32BE(4096);
  return Buffer.concat([salt, partSize, Buffer.from([ours.length]), ours, locked]);
}

function newKeyPair() {
  const pair = createECDH(CURVE);
  pair.generateKeys();
  return pair;
}

/** A device that is off gets the message if it is back within this time. */
const KEEP_SECONDS = 3 * 60 * 60;
const WAIT_MS = 10_000;

export type Push = ReturnType<typeof pushFrom>;

/**
 * Sends in the name of this site. Browsers know it by a public key, and the private one is made
 * from PROXY_SECRET, so there is no second secret to look after. Made slowly (scrypt), because
 * the public key is no secret: nobody should be able to try out a million passwords against it.
 */
export function pushFrom(site: string, secret = 'movetrace') {
  const own = createECDH(CURVE);
  own.setPrivateKey(scryptSync(secret, 'movetrace reminders', 32));
  const point = own.getPublicKey();
  const publicKey = point.toString('base64url');
  const key = createPrivateKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'P-256',
      d: own.getPrivateKey('base64url'),
      x: point.subarray(1, 33).toString('base64url'),
      y: point.subarray(33).toString('base64url'),
    },
  });

  /** A signed note: who sends, to which server, and until when it counts. */
  function pass(server: string): string {
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const exp = Math.floor(Date.now() / 1000) + 12 * 60 * 60;
    const text = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: server, exp, sub: site })}`;
    const signature = sign('sha256', Buffer.from(text), { key, dsaEncoding: 'ieee-p1363' });
    return `${text}.${signature.toString('base64url')}`;
  }

  return {
    publicKey,
    /** False when the browser no longer takes messages: the player took the permission back. */
    async send(to: Subscription, message: Message): Promise<boolean> {
      const { origin, hostname } = new URL(to.endpoint);
      const res = await fetch(to.endpoint, {
        method: 'POST',
        headers: {
          authorization: `vapid t=${pass(origin)}, k=${publicKey}`,
          'content-encoding': 'aes128gcm',
          'content-type': 'application/octet-stream',
          ttl: String(KEEP_SECONDS),
          // Also reaches a phone that lies on the table. Anything less can wait for hours.
          urgency: 'high',
        },
        body: new Uint8Array(encrypt(JSON.stringify(message), to)),
        // Only the servers on our list.
        redirect: 'error',
        signal: AbortSignal.timeout(WAIT_MS),
      });
      if (res.status === 404 || res.status === 410) return false;
      if (!res.ok) throw new Error(`${hostname} refused a message: ${res.status}`);
      return true;
    },
  };
}
