# 14. Deployment: Cloudflare Pages, Vercel, Neon and Docker

## What it does

Puts Movetrace on the internet for free:

- **Cloudflare Pages** serves the web app (HTML, JS, the Stockfish WASM file) and runs a small proxy for `/api`.
- **Vercel** runs the Fastify API as a function (decision D-031). Until Dec 16, 2026 this was Render; Render now asks for a card even on its free plan.
- **Neon** hosts PostgreSQL.

## How a request travels

1. The browser opens `https://movetrace.pages.dev`. Pages sends the files with the COOP/COEP headers from `apps/web/public/_headers`, which Stockfish's multi-threading needs.
2. The app calls `/api/sync/games` on the same address.
3. The Pages Function in `apps/web/functions/api/[[path]].ts` catches every `/api/*` path and forwards the request to `API_ORIGIN` (the Vercel address). It adds `x-client-ip` and `x-proxy-secret` (decision D-024).
4. The API checks the Origin header, the session cookie and the rate limit, talks to Neon, and answers.
5. The answer, including any `Set-Cookie`, goes back through the Function to the browser. To the browser, the cookie comes from pages.dev, so it is first-party.

## Setting it up, step by step

### 1. Neon (database)

1. Create a project. Neon makes a `main` branch; add a `dev` branch for local work.
2. On the `main` branch, click Connect and copy the connection string. That is production's `DATABASE_URL`.

### 2. Vercel (API)

1. Add New > Project, import the repo. **Root directory: `apps/api`**. Framework preset: Other. `apps/api/vercel.json` sets the install and build commands, so leave those as they are.
2. Environment variables: `DATABASE_URL` (the Neon string), `COOKIE_SECURE=true`, `ALLOWED_ORIGINS` (the Pages address), `PROXY_SECRET` (a long random string).
3. Deploy. Check `https://<project>.vercel.app/health`.

How it works: Vercel doesn't run `server.ts` with `app.listen()`. It calls the function in `apps/api/api/index.js`, which re-exports `dist/vercel.js` (built from `src/vercel.ts`). The first request on a new instance builds the app; later requests reuse it. The migrations are the last step of the build (note 117). `vercel.json` rewrites every path to that one function, so Fastify still sees `/api/auth/login` and routes it as usual.

There is a second, small function: `apps/api/api/remind.js`. Vercel starts it once an hour (`schedules` in `vercel.json`) to send the daily reminders (note 124). It has no public address. To start it by hand, or to see its last runs, open the project on Vercel, Observability, Schedules.

### 2b. Render (API, the old way)

1. New > Web Service (or New > Blueprint, which reads `render.yaml`). Pick the repo, the free instance.
2. Build command: `corepack enable && pnpm install --frozen-lockfile && pnpm --filter @movetrace/api build`. Start command: `node apps/api/dist/server.js`. Health check path: `/health`.
3. Environment variables:
   - `NODE_VERSION=24`
   - `DATABASE_URL`: the Neon string (secret)
   - `COOKIE_SECURE=true`
   - `ALLOWED_ORIGINS`: the Pages address, for example `https://movetrace.pages.dev`
   - `PROXY_SECRET`: a long random string (Blueprints generate one)
4. Deploy. On start, the server runs the migrations in `apps/api/drizzle`, then listens. Check `https://<service>.onrender.com/health`.

### 3. Cloudflare Pages (web)

1. Workers & Pages > Create > Pages > Connect to Git, pick the repo.
2. Framework preset: None. **Root directory: `apps/web`**. Build command: `pnpm build`. Output directory: `dist`.
3. Variables: `NODE_VERSION=24`, `API_ORIGIN` = the API address (Vercel), `PROXY_SECRET` = the same value as on the API (mark it encrypted).
4. Deploy, open the pages.dev address, and check that `crossOriginIsolated` is `true` in the browser console.

Why root directory `apps/web`: Pages looks for a `functions/` folder in the root directory. With the repo root as the root directory, the proxy would not be deployed and every `/api` call would return the app's HTML instead.

## Files to read, in this order

1. `apps/web/public/_headers`
2. `apps/web/functions/api/[[path]].ts`
3. `apps/api/vercel.json`, `apps/api/api/index.js`, `apps/api/src/vercel.ts`
4. `render.yaml`
5. `apps/api/src/config.ts`: every environment variable, checked at startup
6. `apps/api/src/server.ts`: migrate, then listen (Docker and local). `apps/api/src/db/migrate.ts`: the step of the build
7. `apps/api/Dockerfile`, `compose.yaml`, `.dockerignore`

## Docker

Not needed to deploy, but the plan asks for it, and it's how many companies ship servers.

- **Image**: a frozen file system with Node, the app and its dependencies. **Container**: a running copy of an image.
- The Dockerfile has a shared base (Node, pnpm and only the `package.json` files, so Docker can reuse the install layers until a dependency changes) and three stages. `deps` installs production dependencies. `build` installs everything, adds the source and builds. The last stage copies only what runs: production `node_modules`, the bundle and the migrations. The final image has no compiler and no source code, so it's smaller and has less to attack.
- It runs as the `node` user, not root, so a bug in the app can't change the system inside the container.
- `compose.yaml` starts PostgreSQL 17 and the API together, with a health check so the API waits for the database.
- CI builds the image and calls `/health` on it (the `docker` job), so a broken Dockerfile turns CI red even though nobody here runs Docker locally.

## Behind the scenes

- **Cold starts:** a Vercel function that hasn't run for a while needs a second or two to start (build the app, connect to the database). Much faster than Render's free tier, where the service stops after about 15 minutes without traffic. The first request after that waits 30 to 60 seconds while it starts. Analysis and puzzles don't need the API, so the app still feels fast; only login and sync wait.
- **Secrets** live in the dashboards and in git-ignored `.env` files. `render.yaml` and `.env.example` only name them.
- **Migrations:** on Vercel they run once per deploy, in the build. `server.ts` runs them at its start, which is simple and safe for one server, as in Docker.

## Common mistakes

- Forgetting `ALLOWED_ORIGINS`: every login returns 403 "Request from an unknown origin".
- `COOKIE_SECURE=true` (the default, D-264) locally over plain http: Safari drops the cookie, so login seems to work but you're logged out on the next request.
- Missing COOP/COEP headers: `crossOriginIsolated` is false and the engine can't use threads.
- Different `PROXY_SECRET` values on Pages and Vercel: the API answers 403 to everything, so accounts and sync stop (D-540).
- A new `PROXY_SECRET` also changes the key that signs the reminders. Each browser gets a new address the next time Movetrace opens there. Until then its reminders are refused.

## Try this

1. Remove `_headers` from a local build and run `pnpm --filter @movetrace/web preview`. What does `crossOriginIsolated` say?
2. Run the API with `COOKIE_SECURE=true` on localhost and try to log in. Look at the cookie in dev tools.
3. Read the `docker` job in `.github/workflows/ci.yml`. What would fail if `apps/api/drizzle` were not copied into the image?
