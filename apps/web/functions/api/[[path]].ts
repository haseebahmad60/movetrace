/**
 * Cloudflare Pages Function: forwards every /api/* request to the API (on Vercel, D-031).
 *
 * Why: the browser then talks to one site only (the pages.dev address). The session
 * cookie is first-party, SameSite=Lax works, and browsers that block third-party
 * cookies (Safari) still keep users logged in. See decision D-018.
 *
 * Set API_ORIGIN in the Pages project settings, e.g. https://movetrace-api.onrender.com
 */
interface Env {
  API_ORIGIN: string;
  /** The same value as PROXY_SECRET on Render. Set it as an encrypted variable. */
  PROXY_SECRET?: string;
}

export const onRequest = async (context: { request: Request; env: Env }) => {
  const url = new URL(context.request.url);
  const target = new URL(url.pathname + url.search, context.env.API_ORIGIN);
  // The secret below must only ever go to our own API, whatever the path looks like.
  if (target.origin !== new URL(context.env.API_ORIGIN).origin)
    return new Response('Not found', { status: 404 });
  // Pass the original request on, with the browser's Origin header (used for the CSRF check).
  const request = new Request(target, context.request);
  // Tell the API who the user really is, so rate limits are per user, not per proxy.
  // set() overwrites anything the browser sent under these names.
  request.headers.set('x-client-ip', context.request.headers.get('cf-connecting-ip') ?? '');
  if (context.env.PROXY_SECRET) request.headers.set('x-proxy-secret', context.env.PROXY_SECRET);
  else request.headers.delete('x-proxy-secret');
  // Don't follow redirects here: Sign in with Google answers with redirects (to Google and
  // back to the app) that must reach the browser, cookies and all.
  return fetch(request, { redirect: 'manual' });
};
