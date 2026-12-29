import { createHash } from 'node:crypto';

/** A slow answer must not hold up a sign-up. */
const WAIT_MS = 1_500;

/**
 * Is this password in a public leak? Bots try those lists on every site (D-542). Asks "Have I
 * Been Pwned" with only the first 5 characters of the password's SHA-1. It answers with some
 * hundred hashes that start like that, and we look for ours, so it never learns the password.
 * When the service doesn't answer, the password is allowed: our own list and the limits stay.
 */
export async function isLeakedPassword(password: string): Promise<boolean> {
  const hash = createHash('sha1').update(password).digest('hex').toUpperCase();
  try {
    const res = await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, {
      // Made-up rows with count 0, so the size of the answer gives nothing away.
      headers: { 'add-padding': 'true' },
      signal: AbortSignal.timeout(WAIT_MS),
    });
    if (!res.ok) return false;
    const row = (await res.text()).split(/\r?\n/).find((l) => l.startsWith(`${hash.slice(5)}:`));
    return row !== undefined && Number(row.split(':')[1]) > 0;
  } catch {
    return false;
  }
}
