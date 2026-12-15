# Progress

Updated at the end of every session. A new session starts by reading CLAUDE.md, then this file.

## Where we are

**Phase D: all code and docs done (Dec 16, 2026). The gate (a public demo) waits on the live deploy**, which needs two dashboard steps from Haseeb (see Open asks).

## Phase gates

| Phase | Gate                                         | Result                                                                                              |
| ----- | -------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| A     | Monorepo, CI green, empty web app deployable | Passed Dec 15. CI green; build output has COOP/COEP `_headers`. Live deploy waits for Phase D.      |
| B     | 100 rapid games analyzed in under 15 minutes | Passed Dec 16: 12.6 minutes, 4-core laptop, 3 workers, depth 14 (`apps/web/scripts/benchmark.mjs`). |
| C     | MVP feature complete                         | Passed Dec 16. Checklist below.                                                                     |

## Phase C gate check

Each MVP item from CLAUDE.md:

1. Import from Chess.com: several accounts, time control and date filters, rate limited. Done in Phase B.
2. Stockfish in Web Workers, win-probability scoring, decided positions skipped, three mistake kinds. Done in Phase B.
3. Tags: phase, clock left, hanging piece, fork, missed mate, back rank. Done in Phase B.
4. Puzzles weighted by severity, shuffled (no two from the same game within 10) and grouped by game, spaced repetition, retired after 4 solves in a row, any move that keeps the result accepted. Done.
5. Deja vu: repeated positions and pawn structures with the player's record, split by color. Done.
6. Accounts and sync, every attempt logged in `puzzle_attempts`. Done.
7. Buy me a coffee link in the footer and on the Account page. Done, with a placeholder URL.

Checked by hand in headless Chromium against a local API on PGlite: import, analyze, solve a puzzle, sign up, sync.

## Notes from Phase B

- Chess.com's bot protection blocks headless Chrome, so the benchmark replays the account's archives from local files (`CHESSCOM_DIR`). A normal browser imports directly.
- The live mistake counter had a race between workers, fixed in `analyze.ts`. A 12-game rerun found 14 mistakes, about 1.2 per game.
- 12.6 minutes is close to the limit. If a slower laptop fails it: use all cores instead of cores minus one, or depth 13.

## Done so far

- Phase A: pnpm monorepo, strict TypeScript, ESLint, Prettier, CI, public repo.
- Phase B: classifier, Chess.com import with rate limiting, PGN and clock parsing, motifs, Stockfish worker pool, Import, Games and Mistakes pages, benchmark.
- Phase C: puzzles, scheduler and deja vu in core; Puzzles, Deja vu and Account pages; API with Drizzle schema and migrations, argon2 and session auth, Origin check against CSRF, rate limits, sync routes, the repeated-mistakes SQL; sync queue in the web app; same-site `/api` proxy.
- Tests: 111 in core, 23 in the API.
- Docs: decisions D-001 to D-022, learn notes 01 to 12, glossary (76 terms), interview questions (39).

## Phase D: done so far

- Playwright end-to-end tests (`e2e/`, `pnpm e2e`): import, analyze, solve a puzzle, sign up and sync, plus quick page checks. CI runs them in their own job.
- API Dockerfile and `compose.yaml`; CI builds the image and checks `/health`.
- `render.yaml` with every variable; the Pages proxy sends the client IP with a shared secret so rate limits are per user (D-024).
- README with an architecture diagram, demo steps and deploy settings.
- docs/final-summary.md, learn notes 13 (testing) and 14 (deployment), decisions D-023 to D-025, glossary (88 terms), interview questions (51).

## Next

1. Once Render and Pages exist: set the variables from docs/learn/14-deployment.md, open the pages.dev address, and run through the demo steps in the README.
2. Put the live address in the README.
3. When Haseeb has a Buy me a coffee page, put its URL in `apps/web/src/links.ts`.

## Answered

- GitHub: public repo approved and created (Dec 15).
- Chess.com test username: `haseebatchess`.
- Buy me a coffee: no page yet. Placeholder in `apps/web/src/links.ts`.
- Hosting: free `pages.dev` address; Neon dev branch for local API work (D-008).
- Accounts: Haseeb created Cloudflare and Render and connected them to Claude; Neon was in progress (Dec 15). Another thread is setting up Neon and Render.

## Open asks for Haseeb

1. **Create the Render web service** in the dashboard (Render's connector refuses without a card on file; the dashboard allows free services without one). Settings are in docs/learn/14-deployment.md. The deploy thread then adds the secrets.
2. **Create the Cloudflare Pages project** with Connect to Git. Use root directory `apps/web`, build command `pnpm build`, output `dist`. With the repo root as root directory, the `/api` proxy would not deploy.
3. **Buy me a coffee URL**, whenever you make the page.

## Questions about the plan

- The plan's "who writes what" table says you write the core logic. Your brief says I implement everything. I followed the brief (D-001).
- The plan's CI section says "deploy on merge to main". Deploys need the hosting accounts, so CI only checks for now; deploy steps come in Phase D.
- The plan says pattern stats are SQL on the server. Deja vu needs every position of every game, which only the browser has, so the main deja vu view runs in the browser. The server has the SQL version for mistakes (D-021).

## Known limitations so far

- Motif detection looks one move deep, so it misses some tactics.
- Puzzles are one move long. Promotions in puzzles always become a queen.
- Analysis uses the lite Stockfish network at depth 14.
- On a new browser, games have to be re-imported for deja vu and the Games page. Puzzles and reviews come back from sync right away.
