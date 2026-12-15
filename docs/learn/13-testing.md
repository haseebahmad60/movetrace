# 13. Testing: unit, API and end-to-end

## What it does

Movetrace has three layers of tests. Each catches a different kind of bug.

| Layer      | Tool                             | Where                | How many | Speed         |
| ---------- | -------------------------------- | -------------------- | -------- | ------------- |
| Unit       | Vitest                           | `packages/core/test` | 111      | about 2 s     |
| API        | Vitest + `app.inject()` + PGlite | `apps/api/test`      | 26       | about 20 s    |
| End-to-end | Playwright + Chromium            | `e2e/`               | 4        | about 1.5 min |

This shape is called the test pyramid: many fast tests at the bottom, a few slow ones at the top.

## How it works, step by step

### Unit tests (core)

Core is pure functions: a FEN in, a key out; evals in, a mistake out. So a test is "call it, check the result". No browser, no server, no mocks. Where randomness is involved (shuffled puzzles), the function takes a seeded random number generator, so the test gets the same "random" order every time and can check rules like "no two puzzles from the same game within 10" over 30 different seeds.

### API tests

1. `createTestApp()` in `apps/api/test/helpers.ts` makes a fresh in-memory Postgres (PGlite), runs the real migrations, and builds the Fastify app.
2. `app.inject({ method, url, headers, payload })` sends a fake HTTP request straight into Fastify. No port is opened.
3. Tests check the status code, the JSON body, the cookies, and the database rows.

Because PGlite is real Postgres, the SQL in the routes is really executed. A typo in a query fails the test.

### End-to-end tests

1. `pnpm e2e` runs Playwright with `playwright.config.ts`.
2. Playwright starts two servers (`webServer`): the API with `DATABASE_URL=pglite://memory`, and `vite build` + `vite preview` for the web app. It waits until both answer.
3. `e2e/chesscom.ts` intercepts every request to `api.chess.com` with `page.route()` and answers from `packages/core/test/fixtures/chesscom-month.json`.
4. `e2e/train.spec.ts` clicks through like a user: import 4 games, analyze them (real Stockfish in real workers), open Puzzles, solve one, create an account, and check the sync message.
5. To solve the puzzle, the test reads the shown position from `data-fen`, looks up the matching mistake in IndexedDB, and clicks the from-square and to-square. The square's pixel position comes from the board's size and orientation.

## Files to read, in this order

1. `packages/core/test/classify.test.ts`: a simple unit test file
2. `packages/core/test/puzzles.test.ts`: seeded randomness and rule checks
3. `apps/api/test/helpers.ts`, then `apps/api/test/auth.test.ts`
4. `apps/api/test/client-ip.test.ts`: testing a helper with a tiny Fastify app
5. `playwright.config.ts`, `e2e/chesscom.ts`, `e2e/train.spec.ts`
6. `.github/workflows/ci.yml`: the `e2e` job

## Behind the scenes

- **Why not mock everything?** A mock only checks that your code calls the mock the way you think it should. If your idea is wrong, the test still passes. Real Postgres (PGlite) and a real browser remove that gap.
- **Why replay Chess.com?** Chess.com blocks headless browsers, and live data changes. A saved fixture gives the same 4 games every run, so the test can say "4 new games" exactly.
- **Why `getByRole` and `getByLabel`?** They find elements the way a user (or a screen reader) does: "the Import button", "the Email field". Tests written this way also check basic accessibility, and they don't break when a CSS class changes.
- **Flaky tests** pass sometimes and fail sometimes. The usual cause is waiting a fixed time ("sleep 2 seconds"). Playwright's `expect(...).toBeVisible()` retries until the condition is true or a timeout passes, so the tests wait exactly as long as needed.
- A bug this setup caught on day one: an old `vite preview` from an earlier session was still serving a stale build on port 4173, so the test waited for an element that didn't exist. The config now always starts fresh servers.

## Common mistakes

- Tests that depend on each other's data. Each API test file gets its own database; each Playwright test gets a fresh browser profile.
- Asserting on text that changes (times, random order). Assert on stable things, or use a regex.
- Running end-to-end tests for logic that a unit test could check in milliseconds.

## Try this

1. Break `classifyMove` (change the blunder threshold) and run `pnpm test`. Which tests fail?
2. In `e2e/train.spec.ts`, click a wrong square instead of the best move. What does the page show, and how would you assert it?
3. Run `pnpm e2e --headed` to watch the browser do the clicks.
