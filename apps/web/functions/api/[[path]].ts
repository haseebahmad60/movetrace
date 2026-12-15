/**
 * Cloudflare Pages Function: forwards every /api/* request to the API on Render.
 *
 * Why: the browser then talks to one site only (the pages.dev address). The session
 * cookie is first-party, SameSite=Lax works, and browsers that block third-party
 * cookies (Safari) still keep users logged in. See decision D-018.
 *
 * Set API_ORIGIN in the Pages project settings, e.g. https://movetrace-api.onrender.com
 */
interface Env {
  API_ORIGIN: string;
}

export const onRequest = async (context: { request: Request; env: Env }) => {
  const url = new URL(context.request.url);
  const target = new URL(url.pathname + url.search, context.env.API_ORIGIN);
  // Pass the original request on, with the browser's Origin header (used for the CSRF check).
  return fetch(new Request(target, context.request));
};
