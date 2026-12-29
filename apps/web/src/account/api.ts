import { reportError } from '../errors';
/**
 * Small wrapper around fetch for our API.
 * The API is served under the same site as the web app (/api/...), through Vite's proxy
 * in development and a Cloudflare Pages Function in production (decision D-018).
 * That keeps the session cookie first-party, so SameSite=Lax works.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    issues?: { message: string }[];
  };
  if (!res.ok) {
    const err = new ApiError(
      res.status,
      // What is wrong with an email or a password is written for the player.
      (path.startsWith('/auth/') && data.issues?.[0]?.message) ||
        data.error ||
        `Request failed (${res.status})`,
    );
    // The server reports its own bugs. This also catches a server that never answered.
    if (res.status >= 500) reportError(err, `API ${method} ${path.split('?')[0]} (${res.status})`);
    throw err;
  }
  return data as T;
}

export interface User {
  id: string;
  email: string;
  /** False for accounts that only sign in with Google. */
  hasPassword?: boolean;
  google?: boolean;
  /** Other browsers and devices where this account is logged in (D-343). */
  otherSessions?: number;
}

export async function currentUser(): Promise<User | null> {
  try {
    return (await api<{ user: User }>('GET', '/auth/me')).user;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}
