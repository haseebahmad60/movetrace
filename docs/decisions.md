# Decisions

The ten that shaped the app are in [top-decisions.md](top-decisions.md). This is the full log, to look things up in.

One entry per technical decision: what we chose, why, and what else we looked at. Newest at the bottom. Numbers skip, because sessions that ran side by side each got a range. Numbers never change, so other notes can point to them.

---

## D-001: Claude writes all the code

**Chose:** Claude implements everything, including the core logic (classifier, position keys, scheduler, auth).
**Why:** Haseeb's brief for this build says "I want you to do all the implementation" and that he will study the code afterwards. The plan's "Who writes what" table assumed he would write the core himself. The brief is newer, so it wins.
**Considered:** Following the plan's split. That would block progress on his exam schedule.
**What this changes:** The plan's CLAUDE.md rule "never write files in packages/core/src/analysis without being asked" is dropped. To make up for it, every core module gets a learn note in docs/learn/ so he can study it in detail.

## D-002: Project lives in D:\MoveTrace

**Chose:** D:\MoveTrace as the repo root.
**Why:** It's the folder Haseeb set up and pointed me to. The plan mentions D:\Projects\chess-trainer only as an example. The important part (D drive, not C) is the same.

## D-003: Plain pnpm workspaces, no Turborepo or Nx

**Chose:** Root scripts like `pnpm -r test` that run each package's script in turn.
**Why:** Three packages don't need a build orchestrator. Fewer tools means fewer things to learn and debug.
**Considered:** Turborepo (caching and parallel runs; worth it at maybe 10+ packages), Nx (much heavier).

## D-004: Node.js 24 LTS

**Chose:** Node 24, pinned in `.nvmrc` and `package.json` `engines`, and used in CI.
**Why:** It's the current LTS line and already installed on Haseeb's laptop (v24.14). Render supports it.
**Considered:** Node 22 (older LTS, no benefit for a new project).

## D-005: packages/core is shared as TypeScript source, not pre-built

**Chose:** packages/core's `package.json` points straight at `src/index.ts`. The web app (Vite) and the API's bundler compile it as part of their own build.
**Why:** No separate build step for core, no stale `dist/` folder, and "go to definition" in VS Code lands on the real source.
**Considered:** Building core with `tsc` into `dist/` first. That's the classic library approach, but it adds a watch process during development and a build-order problem in CI.
**Trade-off:** Every app that uses core must be able to compile TypeScript. All of ours can (Vite for web, tsup/tsx for the API).

## D-006: TypeScript 6.0, not 7.0

**Chose:** TypeScript `~6.0.3`.
**Why:** TypeScript 7 is the new compiler rewritten in Go. It's the "latest" on npm, but typescript-eslint (our linter's TypeScript support) only supports up to 6.0 so far. TS 6 has the same language features we need.
**Considered:** TS 7 without type-aware linting. Faster type checks, but we'd lose lint rules. Revisit when typescript-eslint supports 7.

## D-007: Accept new package versions with pnpm's "minimum release age" exclusions

**What happened:** pnpm 11 waits a few days before installing brand-new package versions. This protects against a hijacked package being published and installed before anyone notices. A few of our dependencies (vite 8.4.4, typescript-eslint 8.76.0) were newer than that window, so pnpm listed them under `minimumReleaseAgeExclude` in pnpm-workspace.yaml.
**Chose:** Keep the exclusions for now. Once those versions are older than the window, the list can be deleted.
**Also:** `allowBuilds: esbuild: true`. pnpm doesn't run packages' install scripts unless you allow them. esbuild needs its script to fetch its native binary, and tsup uses esbuild.

## D-008: Free hosting addresses and a Neon dev branch

**Chose:** Web on the free `*.pages.dev` address. For running the API locally, a free Neon "dev" branch of the database instead of Docker. Tests use PGlite (Postgres compiled to WASM, runs inside the test process).
**Why:** Haseeb asked for the recommended option. A custom domain costs money and adds nothing for a demo. A Neon branch needs no install, and is the same Postgres version as production. PGlite makes tests run anywhere, including CI, with no database server.
**Considered:** Docker Desktop with a local Postgres (closest to production, but a big install on a laptop that's short on C: space; the plan still lists Docker as a Phase D learning goal for the API image).

## D-009: API is bundled with tsup

**Chose:** `tsup` bundles apps/api/src/server.ts (and packages/core, see D-005) into one `dist/server.js`. In development, `tsx watch` runs the TypeScript directly.
**Why:** Node can't run our TypeScript workspace package directly in production. Bundling solves it in one step.
**Considered:** Running `tsx` in production (works, but slower start and an extra runtime dependency).

## D-010: Skip inaccuracies; thresholds 20 and 30 points of win chance

**Chose:** A move is a mistake if it loses 20 to 30 percentage points of win chance, a blunder at 30 or more. A missed win is going from 70% or more to under 55%. Inaccuracies (10 to 20) are not saved. Code: `packages/core/src/classify.ts`.
**Why:** These are the Lichess thresholds, which players already understand. Inaccuracies make weak puzzles (often several moves are about equal) and would flood the list.
**Considered:** Centipawn thresholds (the plan rules them out: -2 pawns at +9 and at 0 are very different), and per-rating thresholds (more complex, no clear gain for the MVP).

## D-011: Decided positions and a simple phase rule

**Chose:** Skip a move if the mover was already at -6 or worse, or was at +6 or better and is still at +3 or better after it. Phase: endgame at 26 points or less of pieces on the board (start is 62), else opening in the first 12 moves, else middlegame.
**Why:** The plan says skip decided positions. But throwing away a +8 position into a draw is a real mistake, so "still winning after" is the real test, not just "winning before". The phase rule is short enough to explain in an interview.
**Considered:** Lichess's "divider" (more accurate, much more code).

## D-012: A pool of single-threaded engines, one game per engine

**Chose:** Use Stockfish's "lite single-threaded" build. Start one Web Worker per CPU core minus one (max 6). Each worker takes the next whole game from a shared list.
**Why:** Games are independent, so running several in parallel scales almost perfectly. A single multi-threaded engine loses some speed to coordination between threads, and needs SharedArrayBuffer (cross-origin isolation). With single-threaded engines the app works even without COOP/COEP headers. We keep the headers anyway so the multi-threaded build stays an option.
**Considered:** One multi-threaded engine (the plan's default); the full 94 MB network (stronger but very slow to download).

## D-013: The engine talks to the page directly

**Chose:** The Stockfish worker is the only worker. The page sends UCI commands and waits for answers (`apps/web/src/engine/engine.ts`). Parsing the PGN and finding mistakes runs on the page.
**Why:** The heavy part is the engine search, and that is already off the main thread. Classifying one game takes a few milliseconds, so an extra "analysis worker" in between would add code without making the page smoother.
**Considered:** A wrapper worker that owns the engine and does the classifying too. Worth it later if profiling shows the page stutters.

## D-014: Depth 14 per position

**Chose:** `go depth 14` for every position.
**Why:** In Node, the lite engine needs about 200 ms per position at depth 14 and 50 ms at depth 12. Depth 14 is still fast enough for the 15-minute gate with several workers, and finds more tactics than depth 12. The browser benchmark result is recorded in docs/progress.md.
**Considered:** A fixed node count (more even timing, but node counts were much slower here), time per move (results depend on how busy the laptop is).

> Changed by D-524: depth 14 is now for the positions around moves that change the win chance.

## D-015: Playwright browsers live in D:\MoveTrace\.cache

**Chose:** `PLAYWRIGHT_BROWSERS_PATH=D:/MoveTrace/.cache/ms-playwright`. The folder is git-ignored.
**Why:** By default Playwright downloads Chromium to the C drive, which is short on space, and CLAUDE.md says to keep project files on D.

## D-016: Puzzles come from all three mistake kinds; one move deep

**Chose:** Every saved blunder, mistake and missed win becomes a puzzle. The puzzle is the position before your move; the task is to find the engine's best move. One move, not a whole line.
**Why:** Inaccuracies are already filtered out (D-010), so everything left lost at least 20 points of win chance. That's "serious". Severity still matters: it's the weight in the shuffled order. One-move puzzles are honest: the engine's best reply after the first move is often not the only good one, so longer lines would reject good answers.
**Considered:** Blunders only (too few puzzles for a 1650 player, about 0.5 per game); multi-move lines from the engine's PV (more work, more false "wrong" answers).

## D-017: Accepting other moves, and promotions

**Chose:** A move other than the solution is accepted if the engine (depth 12) says it leads to the same expected result (win 70%+, loss 30% or less, else draw) or better, and does not itself lose 20+ points. Promotions always become a queen.
**Why:** The MVP says "accept every move that keeps the result". The second rule stops the original mistake from being accepted when it lands just inside the same bucket. The check uses the mistake's stored `winBefore`, not the stored engine evals, so it still works after restoring from the server, where evals aren't kept. Underpromotion puzzles are very rare; a promotion picker can come later. (Replaced by D-048: the player now picks the piece.)
**Considered:** Only accepting the engine's move (frustrating when two moves both win).

## D-018: The API is reached through the web app's own address

**Chose:** The browser always calls `/api/...` on the web app's address. In development Vite forwards it to `localhost:3000`. In production a Cloudflare Pages Function (`apps/web/functions/api/[[path]].ts`) forwards it to Render.
**Why:** The web app (pages.dev) and the API (onrender.com) are different sites. A cookie set by the API would be a third-party cookie, which Safari blocks and which needs `SameSite=None`. Going through one address makes the cookie first-party, so `SameSite=Lax` works everywhere and also blocks most CSRF.
**Considered:** CORS with credentials and `SameSite=None; Secure` cookies (breaks in Safari, weaker CSRF story); putting both on a custom domain (costs money).

## D-019: Sessions in the database, token hashed

**Chose:** Login creates a random 32-byte token. The cookie holds the token; the `sessions` table holds its SHA-256 hash. Cookies are `httpOnly`, `SameSite=Lax`, and `Secure` in production. Sessions last 30 days. Logout deletes the row. Each login deletes expired rows (D-262; first a daily job).
**Why:** The plan picks server sessions over JWT because they can be revoked: delete the row and the cookie is dead. Hashing the token means a stolen database backup can't be used to log in. SHA-256 is enough here (unlike passwords) because the token is long and random, so it can't be guessed.
**Considered:** JWT (can't be revoked before it expires); storing the raw token (simpler, but a database leak becomes an account takeover).

## D-020: PGlite for tests and for local development

**Chose:** API tests run against PGlite, Postgres compiled to WASM, in-memory, one fresh database per test file. `DATABASE_URL=pglite://.pglite` runs the API locally the same way, with data in `apps/api/.pglite`.
**Why:** No Docker on Haseeb's laptop, and tests should run in CI without a database server. PGlite is real Postgres, so SQL features like `ON CONFLICT`, `array_agg ... FILTER` and `gen_random_uuid()` behave the same as on Neon.
**Considered:** Mocking the database (tests would pass while the SQL is wrong); SQLite (different SQL dialect); a Neon branch for tests (needs network and a secret in CI).

## D-021: Deja vu is computed in the browser; the server has the SQL version too

**Chose:** The Deja vu page computes repeated positions and pawn structures in the browser from all imported games (`findRepeated` in core). The server has `GET /api/stats/repeated-mistakes`, the plan's SQL query over mistakes.
**Why:** "Positions you reach again and again" needs every position of every game, and the plan keeps full games in the browser only. The server only has mistakes, so it can answer "positions where you went wrong in 3+ games" but not "positions you reached". Both are useful; the browser version is the main feature. Patterns are split by the player's color, because reaching a position as White and as Black are different experiences.
**Considered:** Uploading every position to the server (about 80 rows per game; big tables on a free database for little gain).

## D-022: Sync is a queue, games before progress

**Chose:** Analysis and puzzle attempts write to a local `syncQueue` table in the same transaction as the data itself. "Sync" (and logging in) sends the queue: games with their mistakes first, then reviews and attempts. Items leave the queue only after the server accepts them. The server ignores a repeated attempt (unique on user, mistake, time).
**Why:** The app keeps working offline, and a failed sync just retries later. Sending games first matters because the server can only store a review for a mistake it knows. Making the server ignore duplicates means retrying is always safe (the request is "idempotent").
**Considered:** Syncing on every change (chatty, fails offline); full two-way sync with conflict resolution (much more code; local data wins is enough for one user on a few devices).

## D-023: End-to-end tests replay Chess.com and run the real API on PGlite

**Chose:** Playwright tests in `e2e/` at the repo root. Playwright starts the real API (in-memory PGlite) and the built web app, and drives Chromium. Requests to `api.chess.com` are answered from the core test fixture (one month, four real games). The main test imports, analyzes, solves a puzzle (it reads the right answer from IndexedDB and clicks it), signs up and syncs. CI runs them in their own job.
**Why:** Unit tests can't catch a broken wire between pages, workers, the proxy and the API. A few slow tests that walk the whole flow catch those. Chess.com blocks headless browsers, and a live site would make tests flaky anyway. Solving the puzzle by reading the stored answer keeps the test exact without hard-coding positions.
**Considered:** Mocking the API in the browser (wouldn't test cookies, the proxy or the database); testing against live Chess.com (blocked, and flaky).

## D-024: The Pages proxy sends the client IP with a shared secret

**Chose:** The Pages Function adds `x-client-ip` (from Cloudflare's `cf-connecting-ip`) and `x-proxy-secret`. The API's rate limiter uses `x-client-ip` only when the secret matches `PROXY_SECRET`, compared with `timingSafeEqual`. Otherwise it uses the connection's IP.
**Why:** Behind the proxy every request comes from a Cloudflare address. Without this, all users would share one login limit (10 per minute) and one global limit, so a busy minute would lock everyone out. The secret stops a caller who goes straight to Render from faking `x-client-ip` to dodge the limits.
**Considered:** Fastify's `trustProxy` with `X-Forwarded-For` (anyone calling Render directly can forge it); no rate limits per IP (no protection against password guessing).

## D-025: A Dockerfile and compose file, but Docker stays optional

**Chose:** `apps/api/Dockerfile` (production deps, build, and a slim runtime stage) and `compose.yaml` (API plus PostgreSQL 17). CI builds the image and checks `/health`. Render still builds with Node directly from `render.yaml`.
**Why:** The plan asks for Docker basics: an image for the API and Postgres in compose. Haseeb's laptop has no Docker, so local work uses PGlite (D-020), and building the image in CI proves the Dockerfile works. Render's native Node build is faster on the free plan than building an image.
**Considered:** Deploying the image on Render (slower builds, same result); no Docker at all (misses a learning goal of the plan).

## D-026: Gamification is added after the MVP, at Haseeb's request

**Chose:** Build the plan in docs/archive/plan-v2.md: phase E (sharper training), F (gamification), G (sync, tests, notes). CLAUDE.md listed gamification and a streak tracker as "not in the MVP"; the MVP is done and Haseeb asked for them on Dec 16, so they are now in scope. Lessons, Lichess, Maia and mobile are still out.
**Why:** His request, with "go with the recommended option" for every choice. The MVP gate passed first, as the rules require.
**Considered:** Gamification first (more visible, but the plan's core value is training, so that goes first).

## D-027: Multi-move puzzles, length from the win chance

**Chose:** A puzzle is 3 moves when the best move gives 85% or more, 2 at 70% or more, otherwise 1. After each correct move the engine (depth 12) plays the opponent's best reply. Every move is checked with `keepsResult` against the original win chance.
**Why:** Winning positions need converting, and that is where club players throw games away. Level positions are about one idea, so one move is enough. Using the stored win chance means it works on a new device too, where the full engine analysis isn't available.
**Considered:** Storing the engine's whole principal variation during analysis (it changes the analysis format and the worker, and fixed lines reject good alternatives); a fixed length for all puzzles (too long for quiet positions).

## D-028: Deja vu mistakes get double weight

**Chose:** A mistake whose position or pawn structure (same color) appears in 3 or more of your games counts double in the shuffled order, and is labeled "Deja vu". The Deja vu page links to puzzles from one pattern.
**Why:** It connects the headline feature to training: the positions you keep reaching are the ones worth drilling most. Doubling is simple to explain and test.
**Considered:** A separate deja vu training mode only (people mostly use the default queue, so it would be missed); scaling weight with the number of games (harder to reason about, little gain).

## D-029: XP, levels, streaks and achievements are derived, not stored

**Chose:** Pure functions in `packages/core/src/gamification.ts` compute everything from puzzle attempts, reviews and analyzed games. Nothing new is stored except the daily goal setting.
**Why:** One source of truth. The attempts log already exists and syncs, so a new device gets the same XP for free, and a bug fix in a rule fixes old data too. Computing from a few thousand attempts takes well under a millisecond.
**Considered:** Storing XP and streak counters (fast, but they drift from the log and need their own sync and conflict rules).

## D-030: Streak days use the browser's local time zone; no leaderboards

**Chose:** A day is the user's local calendar day (from the browser). The streak counts days in a row with the daily goal met; today counts as "in progress" until it ends. No leaderboards, coins or lives.
**Why:** A streak that breaks at 5 AM because of UTC feels wrong. Leaderboards need other users' data and reward grinding; the aim is a daily habit on your own mistakes.
**Considered:** UTC days (simpler, but wrong for Pakistan at +5); counting any solved puzzle as an active day (too easy to keep without practicing).

## D-031: The API runs on Vercel's free plan instead of Render

**Chose:** Deploy `apps/api` as one Vercel Function. `apps/api/src/vercel.ts` builds the Fastify app once per instance (migrations included) and hands each request to it; `apps/api/api/index.js` re-exports the bundle; `apps/api/vercel.json` sends every path to that function and pins it to `pdx1`, near Neon's `us-west-2`. `server.ts` and `render.yaml` stay for local runs, Docker and a possible move back.
**Why:** On Dec 16, 2026 Render asked for a credit card before creating even a $0 service, through both its API and its dashboard. Haseeb chose a host that needs no card. Vercel's Hobby plan is free, needs no card, and supports Fastify; he already had an account.
**Considered:** Adding a card on Render (Haseeb said no); rewriting the API for Cloudflare Workers (Fastify and `pg` need Node, so a big rewrite); Koyeb and Fly.io (card required too).
**Trade-off:** No background timer in a function, so expired sessions are no longer deleted daily; they are still rejected when used, because `userForToken` checks the expiry.

> Changed by D-590: the migrations are no longer part of the start.

## D-032: Game accuracy uses Lichess's published method

**Chose:** `gameAccuracy` in `packages/core/src/accuracy.ts` follows lila's `AccuracyPercent.scala`: per-move accuracy from the drop in win chance (`103.1668 × e^(−0.04354 × drop) − 3.1669`, plus 1, clamped to 0..100), then the average of a volatility-weighted mean and a harmonic mean. Win chance uses the same logistic curve we already use for mistakes.
**Why:** Haseeb asked for accuracy instead of "analyzed". Players know the number from Lichess, so using the same method makes ours comparable. It reuses the evals we already store, so no new analysis is needed.
**Considered:** Chess.com's accuracy (CAPS) is not published; average centipawn loss (an older measure that punishes blunders in lost positions too much); a simple mean of move accuracies (one blunder barely shows).

## D-033: Hash routing instead of page state

**Chose:** The page lives in the address (`#/games`, `#/mistakes?game=…`). `apps/web/src/ui/nav.ts` is about 50 lines with `useSyncExternalStore` on `hashchange`.
**Why:** The usability review (heuristic 3): Back didn't work and refresh always went to Import. Hash routes need no server setup on Cloudflare Pages (the server always serves `index.html`), and links like "this game's mistakes" become real links.
**Considered:** React Router (a dependency for 8 pages and 2 parameters); path routing with the History API (needs a Pages rewrite rule for every path).

## D-034: An Overview home page with one "next step", and analysis that outlives the page

**Chose:** The app opens on Overview, which shows a single next-step card (import, analyze or train) with a button that does it, then the stat tiles and weak spots. The analysis run moved from the Games page into a small store (`apps/web/src/engine/run.ts`), shown in the header on every page.
**Why:** Haseeb's report that "after importing nothing happens". One clear next action beats a manual. Before, leaving the Games page hid the progress and the Stop button while the engines kept working.
**Considered:** Starting analysis automatically after every import (surprising, and it uses the CPU without asking); a multi-step onboarding wizard (more UI than three steps need).

## D-035: Puzzles load from a capped, cached queue

**Chose:** Three fixes after Haseeb said puzzles "take forever to load" (with 2,154 games). `shuffledOrder` keeps its counts as it goes instead of recounting inside the loop (it was cubic: with 3,500 due puzzles it never finished). A session loads at most 300 due puzzles, picked by weight with `sampleWeighted`. Each game's position keys are cached in IndexedDB (`gameKeys`, Dexie version 4), worked out in a Web Worker or saved during analysis, so deja vu replays a game once, ever.
**Why:** Measured with 2,000 games and 3,500 mistakes: before, over 2 minutes with no puzzle; after, under 1 second. Nobody solves 300 puzzles in a sitting, and the rest stay due.
**Considered:** Computing the whole queue in a worker (still slow, just not frozen); paging through puzzles one at a time from the database (the "no two from one game within 10" rule needs to see many at once).

## D-036: Sign in with Google uses the server-side authorization code flow

**Chose:** `/api/auth/google/start` redirects to Google with a random `state` (also in a 10-minute httpOnly cookie). `/api/auth/google/callback` checks the state, swaps the code for an ID token with Google directly, checks issuer, audience, expiry and `email_verified`, then finds the user by Google id, or links an account with the same email, or creates a passwordless one. Then a normal session cookie. The button only shows when `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI` are set.
**Why:** The page is cross-origin isolated (COOP/COEP, needed for Stockfish), which blocks Google's sign-in script. A server flow needs no script in the page. It's free, and reuses our sessions. Linking by email is safe because Google says the email is verified.
**Considered:** Google Identity Services button (blocked by COEP); a library like Passport or Auth.js (more code than the two routes); Firebase Auth or Clerk (another service and account, and their own user tables).

## D-037: Deja vu filters and the conversion rate

**Chose:** Deja vu can be narrowed by color, time control, period, opening family, result and minimum games, and sorted by most games, lowest score or most mistakes. The filtering happens on the page over the cached game list (`findDejaVu` in apps/web/src/dejavu/dejavu.ts); the opening family comes from Chess.com's `ECOUrl` header (`openingFamily` in core). The Overview gets a "Converted" tile: of the analyzed games where you reached 80% win chance, how many you won.
**Why:** Haseeb asked for White/Black and other filters. Lichess Insights shows that slicing by color, opening and time control is how people find patterns. Conversion is in both Chessigma's and Aimchess's reports and costs nothing to compute from stored evals. Full comparison in docs/archive/competitor-review.md.
**Considered:** Full opening names with variations (too many, most with one game); filters in the URL (nice for bookmarks, but more code than it's worth now).

## D-038: Sync keeps every row until the server names it as saved, and runs by itself

**Chose:** `POST /api/sync/progress` takes an optional `clientId` per review and attempt and answers with `savedIds` and `skippedIds`. The browser deletes only the saved rows. For a skipped row it queues the puzzle's game (if the browser has it) and runs a second pass in the same sync. Only the newest review of a puzzle is sent, with the time it changed (`updatedAt`); the server keeps a review only if it is newer than the stored one. `syncNow()` is single-flight (one run at a time, later callers share one follow-up run) and holds a Web Lock so two tabs take turns. Sync starts 8 seconds after the last change (debounced), when the browser comes back online, when the tab is hidden, and when you leave the Puzzles page. Failures retry with backoff (30 s up to 10 min). A chip in the header and a block on Settings show pending changes, the last sync time and errors.
**Why:** The old client deleted a whole batch of 500 even when the server reported some rows skipped, so those attempts and reviews were lost without a trace. Retrying needed a manual click. Two clicks (or two tabs) could send the same rows at once.
**Considered:** Failing the whole request when any row is unknown (one orphan row would block all progress forever); retrying forever without queueing the game (a row whose game never reached the server would never sync); a service worker with Background Sync (only Chrome supports it, and the app doesn't have a service worker). Old clients that send no ids still work: they get the counts as before, and a client facing an old server keeps the whole batch if anything was skipped (safe, because repeats are deduplicated).

## D-039: Every wait on a Stockfish worker has a timeout, and a broken worker is replaced

**Chose:** `Engine` rejects instead of waiting forever: 30 s to start, 60 s per position, and at once on a worker `error`. After a failure the engine terminates its worker and rejects every later call. The pool in `analyzeGames` starts a fresh engine and tries the game once more; a game that fails twice is marked failed with the reason (shown on the Games page) and the run moves on. A slot whose engine can't start twice in a row stops; if every slot stops, the games left are marked failed. Stop terminates the engines at once. Each game is saved in its own transaction, so finished games are kept. The puzzle checker also replaces a dead engine and lets the player retry the move.
**Why:** Before, a worker that crashed or never loaded left a promise pending forever: the run never ended, the header said "Analyzing" forever, and Stop only took effect after the current game.
**Considered:** One global timeout for the whole run (can't tell a hang from a big batch); retrying a game many times (a position that crashes Stockfish would loop); restarting the whole pool on any error (throws away healthy engines).

## D-040: Mistake explanations and tactic names come only from the engine's line and the board

**Chose:** The engine's principal variation (up to 8 moves) is now kept for every analyzed position, and each mistake stores the best line and the refutation (the opponent's best line after the played move). `explainMistake` in `packages/core/src/explain.ts` turns these into sentences by measuring things on the board: what the reply captures and whether it was defended, how much material the line wins (`lineOutcome`), whether it ends in mate. Five new tactics (pin, skewer, discovered attack, removing the defender, deflection) are found in `packages/core/src/tactics.ts`, each only when the geometry is on the board _and_ the line proves it (the attacker later captures the pinned or skewered piece, or wins 2+ points, or mates). Mistakes analyzed before this change get their lines on demand: opening one runs Stockfish on the two positions once and saves the result. Migration 0004 adds the five tags on the server.
**Why:** Haseeb asked to understand _why_ a move was bad, without invented explanations. A line from Stockfish plus counting material is factual; a sentence template keyed only on the motif would not be. When the line wins no material, the explanation says the loss is positional rather than guessing a reason.
**Considered:** A language model writing the explanation (sounds good, but can't be checked against the position and may be wrong); MultiPV analysis to compare alternatives (doubles analysis time); storing whole lines on the server (a bigger migration; the on-demand fallback covers a new device).
**Trade-off:** A tactic that the line plays later than its first move (a quiet move, then the pin) is not named. That is deliberate: no label is better than a wrong label.

## D-041: One filter type for the Mistakes page, weak spots and practice sessions

**Chose:** `MistakeFilter` in `packages/core/src/filters.ts` (tactic, phase, kind, serious only, time pressure, game, opening, deja vu pattern). It round-trips through the address bar, so "Practice hanging piece mistakes" is a link to `#/puzzles?motif=hanging_piece`. Weak spots now carry their sample size ("4 of your 6 mistakes"), the average cost, a reliability level (under 6 examples: a hint; 15 or more: strong), and a filter. They are ranked by share × average cost × min(1, examples / 15). A filtered practice session includes every matching puzzle that isn't retired, due or not; if all are retired, those come back.
**Why:** Weak spots were descriptive only. The brief asks that every weakness be something to practice, backed by real counts, without strong claims from tiny samples. One filter shared by three pages means one set of tests.
**Considered:** A separate "training mode" per weakness (more pages, same data); a statistical test for significance (overkill for a personal app, and hard to explain; sample sizes and a plain reliability label are honest and clear).

## D-042: "Are you improving?" compares like with like and says when it can't tell

**Chose:** `improvementReport` in `packages/core/src/trends.ts` takes one time control at a time and only games analyzed at the most common engine depth. It compares the last 10 games with the 10 before them on accuracy, blunders per game, errors per game and score, and the last 10 with all older games on accuracy. A change is called "better" or "worse" only when it is bigger than twice its standard error (a Welch-style check); otherwise "no clear change". With fewer than 10 games on either side it says "not enough games" and how many more to analyze. Tactics missed 3+ times get their own per-10-games comparison. The Progress page shows this with two small SVG charts (accuracy and blunders per game, 10 games per point), the engine name and depth, and how many games at another depth were left out. The Overview shows one line for the most played time control.
**Why:** The brief asks for trends without false claims. Ten games swing a lot by chance; a plain "your accuracy went up 3%" would often be noise. Mixing blitz with rapid, or depth 12 with depth 14, would compare different things.
**Considered:** A chart library (Recharts and similar add 100+ kB for two line charts); a proper significance test with p-values (harder to explain, and the 2-SE rule gives the same answer for this purpose); rolling averages (smooth, but every point shares games with its neighbors, which makes small samples look more solid than they are).

## D-043: The opening report uses Chess.com's opening names only

**Chose:** A new Openings page. `openingReport` in `packages/core/src/opening-report.ts` groups games by opening family (from the PGN's `ECOUrl`, the same `openingFamily` as the filters) and color, with games, W/D/L, score, and for analyzed games accuracy, blunders and errors per game and the top 3 missed tactics. Filters: color and time control. Selecting an opening links to its mistakes, its puzzles and Deja vu filtered to it. Each row has a reliability label by game count.
**Why:** Openings were only a filter. Players want to see where they lose. Opening names come from Chess.com, so nothing is guessed; games with no name are left out, and the page says how many have one.
**Considered:** Naming openings from our own ECO table (would need a large data file and could disagree with Chess.com); variations instead of families (too many groups with one game each); color in the mistake filter (the links cover both colors and say so; one more filter field wasn't worth it yet).

## D-044: Training sessions are filters plus a length, a summary and a suggestion

**Chose:** Six sessions in `packages/core/src/session.ts`: Daily review (the due queue), Tactical weakness (the top tactic in your weak spots), Recent mistakes (your last 20 analyzed games), Time pressure, Deja vu (mistakes in repeated positions or structures) and Blunder recovery (blunders, worst first). Each is a `MistakeFilter` in the address plus `session=<id>`, so it is a link. Sessions other than the daily review take at most 15 puzzles. At the end (or on "End session") `summarizeSession` gives attempted, correct, accuracy, time, and the tactics and phases of the misses; `recommendNext` suggests a tactic missed twice or more, else due puzzles, else the biggest other session. Every attempt still goes through `recordAttempt`, so spaced repetition and XP work exactly as before. The session cards sit below the board, so the puzzle stays first on the page.
**Why:** The brief asks for structured sessions with a purpose and an end. Building them on the existing filter means no new storage and no new sync data.
**Considered:** Storing sessions in the database (the summary is only useful right after the session; attempts are already stored); fixed-length daily review (a backlog of due puzzles is what the schedule asks for; the 300 cap still applies). (Since D-623 the daily review ends at the daily goal.)

## D-045: Backups are one versioned JSON file, checked before anything is written

**Chose:** Settings can export everything in IndexedDB (accounts, games, analyses, mistakes, attempts, reviews, settings) as `movetrace-backup-<date>.json` with `format: "movetrace-backup"` and `version: 1`. Import parses the file, checks the required fields of every row, and shows a table of what is new and what is already here. "Add what's new" never touches existing rows; "Add and replace" overwrites rows with the same key after a confirmation. Attempts are matched by puzzle and time, so they are never duplicated. Nothing is ever deleted by an import. Imported games, attempts and reviews are queued for sync. The deja vu key cache and device-only settings (signed in, last sync) are left out. Code: `apps/web/src/settings/backup.ts`, 11 unit tests.
**Why:** The brief asks for export/import with validation and no silent overwrites. Engine analysis is never synced (too big), so a backup is the only way to move it to another device without analyzing again.
**Considered:** Zod in the web app (one more dependency for seven simple shapes); merging reviews by "newest wins" (a review has no reliable timestamp of its own on old data, so the player chooses instead); CSV (several tables, nested data; JSON is simpler and exact).

## D-046: Dark theme through CSS variables, choice kept per device

**Chose:** Every color in `styles.css` is now a CSS variable. `:root[data-theme='dark']` swaps them for a warm charcoal palette with a lighter green accent (no blue). Settings has Theme: same as my device, light or dark. The choice lives in localStorage and is applied in `main.tsx` before React renders, so there is no flash of the wrong theme. "Same as my device" follows the OS setting live.
**Why:** The brief lists an optional dark theme. Variables made it a palette change instead of a rewrite.
**Considered:** Syncing the theme to the account (a phone and a laptop often want different themes); only `prefers-color-scheme` (no way to override it).

## D-047: Narrow screens get a Menu button; every press re-measures the board

**Chose:** Under 76rem wide the page list folds behind a Menu button (`aria-expanded`, `aria-controls`), which closes after a choice. A "Skip to content" link, `scope` on table headers, keyboard-reachable rows on Deja vu, tables in horizontal scroll boxes, 44 px touch targets on touch screens, smaller page padding on phones. The Games table says which engine and depth made its numbers and that Chess.com's will differ.
Also a real bug found by CI: chessground remembers where the board is and forgets only on scroll or resize. If anything above the board changed height after it appeared (the header wrapping when the puzzle count badge loaded), clicks landed on the wrong squares and moves did nothing. `Board.tsx` now clears chessground's cached position on every mouse or touch press. A Playwright test that pushes the board down 90 px failed before the fix and passes after it.
**Considered:** A bottom tab bar on phones (five tabs would still hide four pages; one menu is simpler); fixing only the header height (any other change above the board would bring the bug back).

## D-048: The player picks the promotion piece

**Chose:** When a pawn reaches the last rank, `Board.tsx` shows a picker over the board with queen, knight, rook and bishop (chessground's own piece images, keyboard focus on the queen, Escape or Cancel puts the pawn back). The chosen piece goes into the UCI move ("e7e8n"), so an underpromotion puzzle is only solved by the right piece. Replaces the "always a queen" rule in D-017.
**Why:** Haseeb asked for it. Auto-queen made underpromotion puzzles impossible and taught the wrong habit.
**Considered:** Auto-queen with a modifier key for other pieces (hidden, and no help on phones); a picker in a column on the promotion square like Lichess (harder to make work at every board size and orientation; a centered picker is clear and simple).

## D-049: Trends always show the change, then how sure we can be

**Chose:** "Are you improving?" now writes every comparison as the numbers and the direction first ("Down 8 points (89% to 81%)"), colored good or bad for the player, and then a plain note on certainty: "Could still be normal variation: results swing a lot over 10 games", or "Bigger than the usual swing between games, so this looks real". Code: `describeChange` in `packages/core/src/trends.ts`.
**Why:** Haseeb's accuracy went from 89% to 81% and the card only said "no clear change". The statistics were right (10 games swing a lot), but hiding a visible drop read as wrong. Show the fact, then the caution.
**Considered:** Dropping the significance test (then every random swing reads like a trend); a confidence interval in numbers (precise but hard to read).

## D-050: A live engine next to the replay boards

**Chose:** The mistake replay and the Deja vu board now have an eval bar on the right and, below, the score, the depth and Stockfish's best line in chess notation, updating as it searches deeper (to depth 18), like the analysis boards on Lichess and Chess.com. One extra Stockfish worker is shared by every live view; when the player steps to another move, the running search gets a UCI "stop" and the new position is searched. A "Live engine" checkbox turns it off (kept per browser). Not on the puzzle board, where it would give the answer away. Code: `engine/live.ts`, `board/EngineView.tsx`, `evalBarWhite`/`formatEval`/`lineToSan` in `packages/core/src/live-eval.ts`.
**Why:** Haseeb asked for it. Stepping through a line is much clearer when you can see how the evaluation moves.
**Considered:** Reusing the analysis pool (it may be busy analyzing games, and live views need answers now); MultiPV with three lines (three times the work for a bar most people read at a glance; can come later).

## D-051: A full game review page

**Chose:** Every analyzed game has a Review page (Games → Review, or "Review the whole game" under a mistake). It labels every move of both players: best, good, only legal move, inaccuracy, mistake, blunder, missed win, with counts and accuracy per player. An eval graph shows White's winning chance over the game; click it to jump. Up to five key moments (the worst errors) are buttons. The board has the live engine from D-050, and every error gets the same explanation as the Mistakes page, rewritten in the third person for the opponent's moves. Code: `reviewGame` in `packages/core/src/review.ts`, `apps/web/src/review/ReviewPage.tsx`.
**Why:** Haseeb asked for a review like Chess.com's Game Review. It reuses what we already store, so it opens instantly and costs no new analysis. Our own names and look; no copied labels like "brilliant".
**Rules:** Mistake, blunder and missed win come from `classifyMove`, the same rule as the Mistakes page, so the pages agree. Inaccuracy is Lichess's 10-point drop. "Only legal move" is shown only when chess.js finds exactly one legal move. "Best" means the engine's first choice.
**Considered:** "Only good move" and "brilliant" labels like Chess.com (they need the second-best line, which we don't store; guessing would be dishonest, and MultiPV would double analysis time); a separate review analysis at higher depth (slower, and the numbers would differ from the rest of the app).

## D-052: Game review analyzes first; review and analysis are separate pages

**Chose:** Rebuilt the review after Haseeb's feedback (it hung after every move and the board was small), following how Chess.com's Game Review works: analyze the whole game first, then show a finished report.

- **Analyze up front.** Opening a review runs its own analysis of every position, with MultiPV 2 (best and second-best move), on several Stockfish workers at once, with a progress bar. The result is saved in a new IndexedDB table `gameReviews` (Dexie version 5), so a reviewed game opens instantly next time. No engine runs while you step through moves; the eval bar reads the saved evals. Code: `apps/web/src/engine/review.ts`.
- **Summary, then moves.** The page opens on a summary (accuracy, label counts with what each label means, eval graph, key moments, "Start the review"). The move view has a large board (up to 760 px, sized to the window), the eval bar, and a coach panel with the label, the explanation, the graph and the move list.
- **Brilliant (!!) and great (!).** Possible only because of the second-best move. Great: the best move, and the second best is 20+ points of win chance worse. Brilliant: the best move, a piece sacrifice (`isSacrifice`: a knight, bishop, rook or queen left where it can be taken for less or for free), the second best is 10+ points worse, and the mover is not worse afterwards. Recaptures never count. Neither label is given in already-decided positions. Also "excellent" (within 2 points of the best move). Code: `packages/core/src/review.ts`.
- **Analysis board, separate.** `#/analysis?game=…&ply=…`: a free board where you can play moves for either side and the live engine follows. The review is a report; the analysis board is for exploring. The live engine now redraws at most once per depth and every 250 ms, so it stays smooth.
  **Why:** A review that waits on the engine at every move feels broken. Analyzing first makes stepping instant. Keeping the free board apart keeps the review simple and fast.
  **Considered:** Running MultiPV 2 in the normal analysis of all games (doubles the time for every import, for labels only the review shows); one page with both modes (more state and more ways to get stuck); Chess.com's exact thresholds (not published, so ours are written down here and shown on the page).

## D-053: Review page laid out like a game report

**Chose:** Following Haseeb's Chess.com screenshots, the review is now one stage: a big board in the center with the eval bar on its left and a player strip above and below (name, rating, accuracy), and a panel on the right. On the summary the panel has a compact table (each label with a round badge between the two players' counts, accuracy on top), the graph, key moments and a large "Start the review" button. In the move view it has the coach card, a large "Next" button, the move list with badges on notable moves, the graph and four large step buttons. Below 70rem wide the panel moves under the board. Our own colors and marks (no blue); no "Game Rating" estimate, since we have no model for one.
**Why:** The earlier page put the board to one side and the summary above it, so the board was small and the page long.
**Considered:** Keeping the summary as a separate page above the board (more scrolling, the board out of view).

## D-054: The app never sits on a blank or endless loading screen; a logo

**Chose:**

- `dbstatus.ts` opens the local database at start. When a newer version of the app opens in another tab (new tables, like `gameReviews` in version 5), the old tab reloads itself instead of failing on a closed database. If the upgrade is blocked by an old tab, the page says to close other Movetrace tabs. If the database can't open at all, the page shows the reason and a Reload button.
- Every page is wrapped in `ErrorBoundary`: an error while drawing one page shows "This page ran into a problem" with a Reload button, instead of a blank site.
- A review of a game with no moves says so instead of crashing.
- Logo: a cream knight on a green board square with a gold dotted trail of an L move (`apps/web/public/logo.svg`). Used in the header and as the favicon. No blue.
  **Why:** Haseeb reported the site "isn't loading" right after the review update added database version 5. In a fresh browser every page loaded, so the likely causes were an old open tab or a page error, which used to leave every page waiting or blank.
  **Considered:** A service worker that updates all tabs (more moving parts than this needs).

## D-055: Puzzle themes, longer puzzles, hint, one retry, Glicko-2 puzzle rating

**Chose:**

- Themes read from the position and the engine's best line (`puzzle-themes.ts`): mate in 1 to 4, the tactics we already tag, sacrifice, quiet move, promotion, check, capture, advantage size, phase and length. A theme filter (`?theme=`) and a Theme menu on the Puzzles page.
- Length: a forced mate runs to the mate; a crushing position (85%+) up to 5 moves, ending early once the player is 6 pawns up with no mate coming. Other puzzles keep the old 1 or 2 moves.
- Hint: rings the piece to move. One retry: the first wrong move is forgiven, the second fails and names the solution.
- A solve with a hint or a retry counts as solved, but the review schedule treats it as a miss so it comes back soon.
- Puzzle rating: Glicko-2 starting at 1500 (RD 350, provisional "?" above RD 110), as on Lichess. Score 1 clean, 0.5 with help, 0 failed. Only the first attempt at a puzzle is rated. Each puzzle's rating is estimated from the player's rating in that game, plus or minus for length, quiet moves, sacrifices, subtle tactics, mate in one and plain captures.
- The rating lives in the browser's settings table and is not synced yet. (Since D-629 it is.)
  **Why:** Haseeb asked for themes, longer puzzles, a hint, a rating and a second chance, and pointed to Lichess. Lichess's puzzle code is open source and well tested, so we follow its ideas: themes from the solution line, Glicko-2, first attempt only.
  **Considered:** Starting at 1000 (Haseeb's suggestion; 1500 is the middle Glicko-2 is built around and corrects itself within about 15 puzzles). Rating puzzles from many players' results like Lichess (we have one player per browser, so we estimate). Ending long puzzles as soon as there is more than one good move, as Lichess does (it made almost every puzzle one move long, and we already accept every move that keeps the result). Scoring a hinted solve as 0 like Lichess (too harsh when every puzzle is the player's own mistake).

## D-056: Games list shows moves and opening; opening insights

**Chose:**

- The Games list shows each game's opening and number of moves instead of the blunder and error counts (Haseeb's request). Errors are still one click away through Review and the Mistakes page.
- The Openings page adds, from Lichess's explorer and Insights: highlight cards (best, needs work, earliest errors; 5 games minimum), a performance rating per opening, the median move of the first error and the share before move 15, the variations inside each opening, and a personal opening explorer (first 24 plies) with a win / draw / loss bar per move.
- PGN moves are read with a small text parser (`pgnSans`) instead of chess.js, because the page reads every game.
  **Why:** The old page listed results per opening but did not say where things go wrong. The first-error move and the explorer show exactly where in the opening the player struggles.
  **Considered:** Comparing with the Lichess masters database (needs an outside API and network calls for every position; out of scope). Showing the move list of each game in the Games table (too long for a table; the review page has it).

## D-057: Each puzzle step has its own baseline; one length rule

**Chose:** A multi-move puzzle judges each of the player's moves against the engine's eval of _that_ step's position (after the opponent's reply), not against the first position. `stepBaseline` and `continueLine` in `packages/core/src/puzzles.ts` do this. `maxPuzzleMoves` in `puzzle-themes.ts` is the only length rule: a forced mate runs to the mate, 85%+ gets up to 5 moves, 70%+ gets 2, anything else 1. Generation, themes, difficulty, XP and achievements all read it. Each attempt saves how many moves the player actually completed (`moves`).
**Why:** With one baseline from move 1, a good second move could be marked wrong when the reply changed the eval, and a bad one could pass. Before this, the web app also stopped mate puzzles early (it checked `ev.mate === null`, which was never true for a non-mate eval object), and XP and achievements used a different length rule than the puzzle page.
**Considered:** Asking the engine for the best line once and requiring exactly that line (rejects good alternatives; the MVP says accept every move that keeps the result).

## D-058: Puzzle rating on the player's own scale

**Chose:** A new player's puzzle rating starts at the median of their last 50 game ratings (clamped 400 to 3000, RD 250), not 1500. Puzzle difficulty is estimated on the same scale: the player's rating in the game the mistake came from, plus or minus for length, quiet moves, sacrifices, subtle tactics, mate in one and plain captures. The UI calls it "estimated difficulty" and explains it in a tooltip. Ratings from before this change are kept when they already had 30+ games; younger ones are rebuilt from first attempts.
**Why:** A 600-rated player started at 1500 and met puzzles estimated near 600, so every solve barely moved the rating and every miss crashed it. With both on one scale, the numbers mean something to the player.
**Considered:** Lichess's crowd-calibrated puzzle ratings (we have one player per browser, so there is no crowd). Keeping 1500 and offsetting puzzles by +900 (hides the problem).

## D-059: One transaction per puzzle attempt

**Chose:** `recordAttempt` (apps/web/src/puzzles/puzzles.ts) reads "is this the first attempt?", saves the attempt, the review schedule, the rating and the sync queue rows, and works out XP inside one Dexie read-write transaction.
**Why:** Before, these were separate writes. A crash between them left an attempt without its schedule, and two tabs could both think they made the first attempt and rate it twice. IndexedDB runs read-write transactions on the same tables one after another, even across tabs, so one transaction fixes both.
**Considered:** A lock with the Web Locks API (works, but a transaction is simpler and also gives all-or-nothing).

## D-060: Reanalysis archives mistakes on the server instead of deleting them

**Chose:** When a game is analyzed again in the browser, the sync sends `mistakesComplete: true` with its mistakes. The server marks every other active mistake of that game as archived (`mistakes.archived_at`, migration 0005) instead of deleting it. Archived mistakes and their schedules are hidden from `/sync/state` and the stats; their old attempts stay. New attempts on an archived puzzle are refused (`rejectedIds`) and dropped from the client queue.
**Why:** A deeper analysis can find 2 mistakes where the old one found 4. Before, the server kept all 4 forever, so a new device got puzzles for mistakes that no longer exist. Deleting them would also delete their attempt history, which the brief forbids.
**Considered:** Hard delete with cascade (loses history). Versioning every analysis (more tables than one user needs).

## D-061: Deja vu cache by generation; a safer keys worker

**Chose:** A generation counter goes up whenever games or mistakes change in any tab (`Dexie.on('storagemutated')`). The deja vu result is cached per generation, so it is rebuilt after an import, an analysis or a backup restore, and never served stale. The keys worker has a 30 s timeout per batch, error and bad-message handlers, one retry with a fresh worker, and a skipped batch is reported instead of being cached as empty.
**Why:** The old cache only knew the number of games, so a reanalysis or a restored backup with the same count kept showing old patterns. A crashed worker left the page loading forever.
**Considered:** Recomputing on every visit (slow with 2,000 games).

## D-062: Strict, versioned backup files

**Chose:** Backups are version 2. Version 1 files are migrated on import. Every row of every table is checked (shapes, ranges, ids that agree with each other, evals with exactly one of cp or mate, settings such as engineCores 1 to 16 and dailyGoal from the allowed list), duplicates and broken references are refused, and files over 200 MB are refused before reading. The whole import is one transaction. A game whose PGN changed drops its cached position keys and review analysis. Duplicate attempts are imported once. An imported daily goal is queued for sync.
**Why:** A hand-edited or damaged file could put rows into the database that later crashed pages, or leave stale caches for a changed game.
**Considered:** A schema library such as Zod in the web app (the API already uses Zod, but in the browser a plain checker keeps the bundle smaller and gives the exact messages we want).

## D-063: CSRF check fails closed

**Chose:** `originVerdict` in `apps/api/src/app.ts`: a request that changes state is refused when the browser says it is cross-site (`Sec-Fetch-Site: cross-site`), when its `Origin` is not on the allow list, or when it has no `Origin` and does not say it is same-origin.
**Why:** The old check let requests without an `Origin` through. Modern browsers always send one or the other header on such requests, so refusing when both are missing blocks forged requests without breaking the app.
**Considered:** CSRF tokens (more moving parts; SameSite cookies plus the origin check are enough here).

## D-064: Game review recovers from engine crashes

**Chose:** If a review engine crashes or hangs, it is replaced and the position is tried again (2 tries). Finished positions are kept, so a second attempt resumes where the first stopped. Cancel terminates every engine at once. The page shows how many engines were restarted.
**Why:** One crashed worker used to fail the whole review and throw away minutes of work.
**Considered:** Restarting the whole review (wastes the finished positions).

## D-065: A tactic label needs the engine line as proof

**Chose:** Hanging piece, fork and back-rank labels now need the engine line to show the tactic working: the forked piece is really captured later, the hanging piece is taken and the material stays won, the back-rank line ends in mate on the back rank. Without a line, "hanging piece" is used only for an undefended piece. Explanations keep engine facts ("Stockfish's reply takes the knight") apart from our reading of them ("Pattern: a fork"), under a separate heading.
**Why:** The old checks looked at one position. They called defended pieces hanging and called double attacks forks even when the line never won anything. A curated test file (`tactics-precision.test.ts`) holds real positive and negative positions.
**Considered:** A full static exchange evaluation (more code, and the engine line already tells us what happens).

## D-066: Clock report

**Chose:** A page (`#/clock`, linked from Progress and Mistakes) with errors per 100 of the player's own moves in four clock ranges (under 10 s, 10 to 30, 30 to 60, over 60), split by time control. Moves come from the `[%clk]` comments of analyzed games. Phase is shown as counts only, because only error moves have a known phase. Every rate shows its counts and is marked "small sample" under 100 moves or 5 errors. The page says plainly that low time and errors appearing together does not prove one causes the other. New filters `clock` and `timeClass` link each cell to its mistakes and puzzles.
**Why:** "40% of my blunders were under 10 seconds" means nothing without the number of moves made under 10 seconds. Rates with real denominators are the honest version.
**Considered:** Per-game rates (games mix all clock ranges, so the denominator is wrong). Replaying every game to get the phase of every move (slow for 2,000 games, for a small gain).

## D-067: "Are old weaknesses coming back?"

**Chose:** A card on Progress compares the last 20 analyzed games with the 20 before them, per tactic, using the same two-standard-error rule as the trends (D-042). It shows the direction, the sample sizes, how many puzzle attempts at that tactic were made before the recent games, and positions or pawn structures where a recent error repeats an earlier one. No XP. The card says that a change is not proof that practice worked.
**Why:** The brief asked for this after each new analysis, without claiming training caused the change.
**Considered:** Before/after each practice session (too few games between sessions to say anything).

## D-068: Pages load on demand; long lists in pages

**Chose:** Every page but the Overview is loaded with `React.lazy` on first visit. The main bundle went from 578 kB to 440 kB (182 to 141 kB gzipped). The Games and Mistakes lists show 300 rows and a "show more" button. The puzzle queue samples on weight first and builds only the picked puzzles, and `mateLength` remembers answers. With 2,000 games and 10,000 mistakes (`apps/web/test/scale.test.ts`) the queue went from about 5.5 s to under 1 s in Node.
**Why:** A player with thousands of games waited seconds for the Puzzles page, and the Games list silently stopped at 300.
**Considered:** A virtualized list library (another dependency; paging is enough at this size).
**Since then:** The pages still have a file each, but a loader of our own replaced `React.lazy` (D-481).

## D-069: No service worker yet; the offline copy is honest

**Chose:** No service worker. The Settings copy no longer says "the app works offline". It now says that data is saved in the browser first, so a dropped connection loses nothing, and that the page itself needs a connection to open.
**Why:** A service worker that caches the app must also keep the COOP/COEP headers that Stockfish's threads depend on, and must update cleanly on every deploy. A broken one can keep users on an old version. Doing it right is a feature of its own; promising offline use without it was not true.
**Considered:** vite-plugin-pwa (a new dependency, and the header and update questions remain).

## D-070: Engine count benchmark

**Chose:** `apps/web/scripts/engine-bench.mjs` runs the real Stockfish files in a headless browser on the same 240 positions with 1, 2 and 3 workers at depth 14. On Haseeb's laptop (ThinkPad T470, Intel i5-7200U, 2 cores, 4 threads; corrected on Dec 17 from "i5-7300U", see D-076) two runs gave: 1 worker 10.0 to 10.2 positions/s, 2 workers 15.4 to 15.6, 3 workers 18.1 to 18.4. The default stays "logical cores minus one" (3 here) and the user can still change it in Settings.
**Why:** The brief asked whether 3 workers help on a dual-core laptop. They do (about 1.8 times one worker), but less than linearly, because two of the four threads share physical cores. Going above 3 would leave no thread for the page.
**Considered:** Defaulting to physical cores (2 here: 15% slower in this test).

## D-071: A game's analysis and mistakes are replaced as a unit on import

**Chose:** A game's analysis and its mistakes come from one engine run on one PGN, so a backup import never mixes them. In "replace" mode, a game whose PGN differs from the one here loses its old analysis and all its old mistakes, then gets the file's (none in the file: the game is unanalyzed again). A game in "replace" mode whose file brings an analysis gets the file's mistakes as its whole set. In "add" mode the game here is kept, so the file's analysis, mistakes and reviews for a changed game are left out. Attempts are always kept: they are the learning history. A review stays unless its puzzle id (game and ply) now names a different position or move; then the old schedule is dropped so it can't drive the new puzzle, unless the file brings a review for it. The game is queued for sync with `mistakesComplete: true`, so the server archives the old mistakes even when the game has no analysis now.
**Why:** The old import cleared only the position-key and review caches. Old mistakes from PGN A survived next to PGN B, so puzzles showed positions that never happened in the stored game.
**Considered:** Detaching attempts from a reused puzzle id by renaming them (breaks the server's duplicate check on puzzle id plus time). Deleting the reviews of every dropped puzzle (they are inert once the puzzle is gone, and the same position may come back after a reanalysis).

## D-072: Clock readings are kept on their own ply

**Chose:** `readClocks` in `packages/core/src/game.ts` walks the PGN movetext token by token and puts each `[%clk]` reading on the move just before its comment. A move without a comment gets `null`, so later readings never shift. Tag pairs, variations, NAGs and other comment text are skipped. Move numbers are checked against the moves counted ("12." is White's 12th move, "12..." Black's). If they disagree, or one move has two different clocks, or a clock comes before the first move, the game's readings are not trusted. The clock report reads an error's clock from the same per-ply readings, at the error's ply, so the errors and the move counts always come from the same data. Games that can't be aligned are left out of every rate and counted on the page. Moves without a reading are in neither the moves nor the errors, and are counted too. 0 seconds is a real reading. Database version 6 recomputes every stored mistake's `clockSeconds` from its game's PGN, so the clock filters agree with the report.
**Why:** `parseClocks` only collected the readings it found. One missing comment made the list shorter than the moves. The report then read the list by ply index, so every later reading sat on the wrong move. `pliesFromPgn` avoided that by dropping the clocks of the whole game, which hid real data.
**Considered:** Replaying each PGN with chess.js and its comment API (about 5 ms a game, so 10 s for 2,000 games on every report load). Guessing a missing reading from its neighbours (inventing data).

## D-073: Opening highlights use the table's filters

**Chose:** `openingHighlights(games, { color, timeClass })` filters the games the same way as `openingReport`, and the Openings page passes both with the same values. A highlight is therefore always a row in the table, and clicking it opens that row's details. A filter that hides the selected opening hides its details too; turning the filter back shows them again.
**Why:** The page passed only the time control to the highlights. With "White" chosen, a highlight could come from Black's games, and clicking it opened nothing because the table had filtered that opening out.
**Considered:** Hiding highlights when a colour is chosen (loses useful information). Computing highlights from the table rows (the rows don't carry the per-game data the first-error highlight needs).

## D-074: Each attempt records its puzzle; XP never reads the puzzle table

**Chose:** Every attempt now saves the puzzle as it was when it was tried: `kind`, `length` (maxPuzzleMoves), `usedHelp` (hint or second try) and `puzzleRating` (its difficulty), next to the moves completed (D-057). XP is computed from these fields. Only a field an attempt lacks comes from the puzzle as it is now, then from the fallback (a one-move mistake, 10 XP). Older attempts are stamped while their mistake still exists: once by database version 7, before a reanalysis removes a game's mistakes, and when attempts arrive from a backup or the server. A stamped attempt is queued for sync again, and the server fills only the empty fields of the stored row (`coalesce`). It does this even when the puzzle is archived; new attempts on archived puzzles are still refused. The API stores the fields in four nullable columns (migration 0006), returns them in `/api/sync/state`, and backups are version 3 (versions 1 and 2 still import). The first-try bonus goes to the earliest attempt at a puzzle by time, so every device with the same attempts gets the same total.
**Why:** XP looked up each attempt's kind and length in the current mistakes table. A reanalysis that removed or changed a mistake changed the XP of attempts made long before, and a new device that never had the mistake fell back to generic values.
**Considered:** Storing the XP number itself, as Haseeb suggested. That bakes in the first-try decision of one device: two devices that try the same puzzle offline would both store the doubled first-try XP. Storing the puzzle's facts and computing XP from them gives the same result everywhere, and it still works if the XP rules change. Inventing kind and length for attempts whose mistake was already gone (we don't know them, so they use the fallback, and this is documented).

## D-075: Old puzzle ratings move to the current scale once

**Chose:** A puzzle rating saved before D-058 (no `seededFrom`, started at 1500) is migrated once, whatever its number of games, and saved with a `migration` record. When at least 80% of the player's first attempts still have a known difficulty (the difficulty the attempt recorded, D-074, or today's estimate from its mistake), the rating is rebuilt: it starts from the player's game ratings (`startRating`) and each first attempt is rated again in time order with today's difficulty model. Attempts whose puzzle is gone are left out and counted. With less history than that, the old value is kept, its deviation is widened to 250, and the next puzzles move it quickly onto the new scale. The old rating is kept in `migration.from` either way. The migration runs when the app starts, before an attempt is rated, and after a backup import. Once saved, `migration` marks the rating as current, so reloads and new games never move it again. `rate()` now carries `seededFrom` and `migration` forward.
**Why:** `loadPuzzleRating` kept any old rating with 30+ games as it was, on the old 1500-based scale, while puzzle difficulty is now estimated on the player's game-rating scale. The younger ones were rebuilt on every read but never saved, so a new import could change them.
**Considered:** Resetting everyone to their Chess.com rating (throws away real puzzle results; the brief ruled it out). A fixed calibration such as "old minus 1500 plus the game rating" (the old rating is partly converged, so a fixed shift over-corrects mature ratings and has no evidence behind it). Old attempts did not record hints or retries, so a replayed solve counts as clean (as before, see known limitations).

## D-076: Benchmark machine named correctly, and the script prints its CPU

**Chose:** The Dec 17 docs named the benchmark laptop an Intel i5-7300U. Haseeb's ThinkPad T470 has an i5-7200U, so D-070, progress.md and learn note 33 now say "ThinkPad T470, i5-7200U". The numbers are unchanged: they were measured once, on that laptop, and are not re-run or adjusted. `engine-bench.mjs` now prints the CPU model (`os.cpus()`) next to the core count, so a future result carries the name of the machine it came from. The Phase B gate (12.6 minutes for 100 games) only recorded "4-core laptop" at the time; it is left as recorded.
**Why:** The script printed only the logical core count, so the model was typed by hand and got the wrong number. Both chips are 2-core, 4-thread Kaby Lake parts, which is why the mistake was easy to make. Results from different machines must not be mixed.
**Considered:** Re-running the benchmark here (a cloud container is a different machine; its numbers would not describe the laptop).

## D-077: The Buy me a coffee link is hidden until it has a page

**Chose:** `BUY_ME_A_COFFEE_URL` in `apps/web/src/ui/links.ts` is empty, and the footer and Settings show the link only when it is set. The Playwright test checks the link's address once it is set, and checks that it is absent until then.
**Why:** The placeholder sent people to Buy me a coffee's home page, which looks like a broken link to a visitor (found in Haseeb's live test, Dec 20).
**Considered:** Keeping the placeholder (misleading). Guessing a page name (could point at a stranger's page).

## D-078: An account filter in the header

**Chose:** With two or more Chess.com accounts imported, the header shows a select: "All accounts" or one account. The choice is kept in `localStorage` and read by `apps/web/src/data/scope.ts` (`scopedGames`, `scopedMistakes`). Every loader that feeds stats, weak spots, puzzles, the puzzle badge, the clock report, recurring weaknesses, openings, deja vu and "Are you improving?" uses them. Changing the account re-mounts the page (the error boundary's key includes it), so every loader runs again. XP, level, streak and the puzzle rating stay for the whole player. A mistake restored from the server without its game has no known account, so it shows only under "All accounts".
**Why:** With two accounts (Haseeb's and Hikaru's in the live test), every number mixed both players, which made weak spots and trends meaningless.
**Considered:** A filter per page (more clicks, easy to forget on one page). Passing the account through every `useLiveQuery` dependency list (many edits; re-mounting gives the same result with one).

## D-079: More tactics named: quiet first moves, forks in lines, and the better move's tactic

**Chose:** `lineMotifs` (packages/core/src/tactics.ts) now tries each tactic starting on the attacker's first, second and third move of the engine line, not only the first. A later start counts only when the whole line still wins material or mates, so a line that gave material away first can't borrow a tactic from later. A new detector, `isLineFork`, finds forks anywhere in a line with the same proof rule as the other tactics (a forked piece is taken on its square and the line wins). `detectMotifs` now adds the tactic in the best line for every mistake, not only missed wins: "you missed a pin" is a tactical weakness too. Database version 8 adds the new labels to stored mistakes (labels are only added) and queues their games for sync.
**Why:** In the live test most mistakes had no tactic name, so "Tactical weakness" had nothing to train and weak spots fell back to general advice. The quiet-move case was already on the known-limitations list.
**Considered:** New motif names such as "double attack" or "trapped piece" (they need a server migration for the tag list; a next step). Looser rules without proof (D-065 chose fewer, correct labels). Measured on the 7 mistakes of the sample month, nothing changed: the 3 unlabeled ones are positional (an endgame pawn lost, a bad trade), which is what the explanation already says.

## D-080: Layout and input fixes from the Dec 20 live test

**Chose:**

- Boards on the review, analysis and puzzle pages fit the window's height: `Board` measures the room left under its top edge, minus whatever sits under it in its column (`data-board-column`), and sets `--fit-h` as the frame's `max-width`. Phones (under 768px wide) are left to the width.
- Tables scroll in their own box: `.table-scroll` is `position: relative`, so the screen-reader caption (absolutely placed) no longer widens the page, and `.main` clips any sideways overflow. Mistakes and Openings tables use the full width; the chosen row's detail opens above the table and scrolls into view.
- Puzzles: "Find the best move" sits above the board on phones, the filters fold behind a button, the board starts on the position (no slide-in from the start position), and the opponent's last move is played on the board first (`openingMove` in puzzles.ts).
- Every board you can move on has a box to type a move (`parseTypedMove` in promotion.ts reads "e4", "Nf3", "nf3", "O-O", "e8=Q" or "g1f3").
- Review: each line says which move it is about ("After your c5, ...", "Instead, Bxg5 was better. Its own line wins ..."), and the board draws the better move in green and the punishing answer in red, with a key.
- Import: the first run takes the newest 10 games (`FIRST_BATCH`), later runs 50. The time estimate uses the speed measured in the last run on this computer (`localStorage`), and during a run, wall-clock time divided by max(games done, engines).
- Sharing: meta description, Open Graph and Twitter tags with a 1200x630 screenshot (`public/og.png`), a real `robots.txt` and `sitemap.xml` (Pages served the app for unknown paths), and a "Try it with sample games" button that loads the developer's month of games shipped in `public/sample/games.json`.
  **Why:** Haseeb's live test on a laptop window and a phone (Dec 20).
  **Considered:** A custom domain. A `.pages.dev` address is free; a domain of your own costs money each year, so it waits for Haseeb. Free options are listed in progress.md.

## D-081: Due reviews come before new puzzles

> Changed by D-220: now every third puzzle is a review, and new ones lead.

**Chose:** The daily queue is built from two lists: reviews whose date has come (most overdue kept when there are too many) and puzzles never tried (picked by weight, as before). `mixReviewsAndNew` in `packages/core/src/puzzles.ts` puts reviews first with a new puzzle in every fourth place, and keeps two puzzles of one game 10 apart across both lists. In "Grouped by game" order the reviews come first, then the new ones. Practice sets add puzzles that are not due yet only at the end. The Overview and the Daily review card show both counts.
**Why:** Reviews and new puzzles shared one pool, picked by how bad the mistake was. With 541 mistakes and 15 due reviews, 0.4 of the reviews showed up in the next 15 puzzles in a simulation. So the schedule existed, but the player almost never saw it work. Now 12 of those 15 places are reviews. En Croissant and Chess Self-Coach also keep the two apart.
**Considered:** Only reviews until they run out (after a few days off, no puzzle from recent games would appear). A daily limit on new puzzles, like Anki (one more setting, and the player can stop when they want).

## D-082: Solving a puzzle before its review date doesn't move its schedule

**Chose:** `review()` returns the same state for a solve before `dueAt`. The attempt is still logged and earns XP. A miss always counts. After a puzzle the page says when it comes back.
**Why:** Practicing a weak spot includes puzzles that are not due. Each solve counted as a full review, so four solves in four minutes retired a puzzle. FSRS makes the time since the last review part of its formula for the same reason: a repeat after minutes says little about next week.
**Considered:** Part credit for early solves, as FSRS gives (needs a memory model; our schedule has four steps). Leaving puzzles that are not due out of practice sets (D-041 lets you practice a weak spot any time, and that is useful).
**Trade-off:** A puzzle already retired by quick repeats stays retired. Changing it back would rewrite the player's history.

## D-083: The move played in the game is never a correct answer

**Chose:** The first step of a puzzle carries the game move (`mistakeUci`), and `judgeMove` refuses it whatever the engine says.
**Why:** Games are analyzed at depth 14, answers are checked at depth 12. In a test on 88 real mistakes, 3 game moves passed at depth 12. Being told "Correct" for the mistake you are training on is the worst answer the app can give. Lichess also fails the game move without asking the engine.
**Considered:** Checking answers at depth 14 (slower on every move, and two searches can still disagree).

## D-084: A wrong move gets a reason, and a finished puzzle gets an explanation

**Chose:** After a wrong move the page says what the opponent answers, what it takes, the material lost and the change in win chance. The text never names the solution, because one more try is allowed. It uses the search that already checked the move, so it costs no extra time. When the puzzle ends, `PuzzleExplanation` shows the same sentences as the Mistakes page and both lines. Each move is a button that shows its position on the puzzle's own board. If a move was right but not the engine's first choice, the page names that choice.
**Why:** The page said "Not that move" and drew an arrow. The explanation existed (D-040), but only on another page with no link to it.
**Considered:** Putting the Mistakes page's replay under the puzzle (a second board on the page). Playing the reply on the board by itself (the player has to find the way back before trying again).

## D-085: Weak spots compare phases by rate

**Chose:** `mistakeInsights` takes the number of moves the player made in each phase. A phase is a weak spot when its blunders and missed wins per 100 moves are at least 1.25 times the rate in the rest of the game, with 3 or more examples and 50 or more moves. The moves are counted from the position keys that the analysis already saves, so no game is replayed. Mistakes without their games (synced to a new device) still use the old count, worded as a count.
**Why:** Counting errors points at the phase that lasts longest. Lichess Insights divides by moves for the same reason.
**Considered:** Rates inside each clock range on the clock report (most cells would hold too few moves). Comparing with other players of the same rating, as Lichess's Tutor does (we don't have their games).
**Trade-off:** When no phase stands out, no phase is named, so some players will see one weak spot fewer.

## D-086: Deja vu leaves out endgames that were already lost

**Chose:** A position doesn't count for a pattern when it is an endgame and the player's chance of winning is under 25% (about 3 pawns down). `lostEndgamePlies` in `packages/core/src/deja-vu.ts` uses the saved engine scores. A game that isn't analyzed has none, so there it counts material: 3 points down or more. The rule applies to each game on its own, so a pawn structure stays if enough other games reached it with a real game still to play. The puzzle queue uses the same patterns, so its deja vu boost follows.
**Why:** Haseeb saw late endgames he was clearly losing. The game was decided earlier, so they say nothing about the pattern.
**Considered:** Leaving out every lost position (falling into the same opening trap again and again is what the page is for). Leaving out every endgame (an even rook ending is worth studying). Leaving out won endgames too (not winning them is a real weakness).
**Trade-off:** The "games" count of a pattern no longer includes games that got there only when lost. The page says so at the top.

## D-087: Import newest games, import all games, and a remembered username

**Chose:** "Import newest games" is on the Import, Games and Overview pages. It takes the time controls imported before (every time control since D-400) and asks only for the months since the last import. "Import all games" takes every time control and every month; it is a tick in the form and a button beside each account. The username field starts with the account imported last. The running import lives outside the pages (`import-run.ts`), like the analysis run.
Each account keeps `importedUntil`: per time control, the moment up to which everything is imported. No new database version, because Dexie needs one only for new indexes.
**Why:** "Import new games" existed at the bottom of the Import page, but it used the form's ticks (only rapid at first), so new blitz games were skipped without a word. It also downloaded every month again. The username had to be typed each time.
**Considered:** Starting from the newest stored game. Months arrive newest first, so an import that stops halfway would leave a hole that is never filled. Starting from the exact time of the last import: Chess.com publishes games with a delay, so a late one would be missed. That's why it reads the whole month again and skips known games. Importing by itself when the app opens (requests nobody asked for; easy to add later).
**Trade-off:** The sample games' account is marked `sample` and never fills the username field. Sample accounts loaded before this change have no mark.

## D-100: Opening insights and an explorer indexed by position

**Chose:** The Openings page has three views: Insights, Explorer and All openings. Games are indexed by position (`buildExplorer`), so different move orders meet. Insights show moves you repeat that cost at least 5 points of win chance (`openingLeaks`), the opponent's lines that score well below or above your usual result (`openingLines`), and your repertoire. The opening detail adds your win chance after 12 moves next to your score, which separates "bad opening" from "lost later". The old move tree (`openingTree`, D-056) is removed.
**Why:** Haseeb asked for useful insights. The old page listed results per opening but never said what to change. The mistake list starts at a 20-point drop, so a smaller error repeated in ten games was invisible.
**Considered:** Raw scores for the lines (0 out of 4 would always win; scores are pulled toward your usual score by four games instead). A repertoire trainer (a new feature; later). Storing the index in the database (it is rebuilt from cached position keys each time the page loads its games).
**Trade-off:** The engine's numbers at depth 14 are rough in the opening. A gambit can show up as a costly move.

## D-101: Lichess's explorer through the player's own login

**Chose:** The explorer's "Lichess players" and "Masters" tabs ask `explorer.lichess.org` from the browser with a token from the player's own Lichess account (OAuth with PKCE, client id `movetrace`, no permissions). The token stays in `localStorage` and is sent only to Lichess. Requests go one at a time, are cached in memory, and stop for a minute after a 429. Master games are asked without a login, and the login is offered only if Lichess answers 401. This replaces the part of D-056 that rejected outside data.
**Why:** Lichess's API reference (version 2.0.190, read Dec 22, 2026) requires a login for the explorer and asks for one request at a time. When checked on Dec 23, 2026, the live server gave 401 for players' games without a login but answered for masters, so the app handles both. It allows unregistered apps to use PKCE, and its terms allow use in your own applications. It is free.
**Considered:** One token of ours behind our API (all users would share one rate limit). Building our own database from Lichess's monthly dumps (far beyond the free tiers). Copying their code (AGPL; ours is written from the API docs).
**Data:** Opening names come from lichess-org/chess-openings, which is public domain (CC0). `apps/web/scripts/build-openings.mjs` builds the file.
**Trade-off:** The player needs a Lichess account for the "Lichess players" tab, and Lichess may start asking for one for masters too. The rating groups are only roughly matched, because Lichess and Chess.com ratings differ.

## D-090: Material is counted from before the played move, and named as pieces

**Chose:** `lineBalance` in `packages/core/src/balance.ts` plays the engine's line from the position before the mistake. It counts what each side takes, cancels equal pieces, and stops before a last capture that can still be answered. In a game review it also knows which piece was taken on the move before. The text says "you lose a rook for a bishop (2 points of material)".
**Why:** The count started after the played move, so what that move took was left out. In the four sample games, Bxf6 followed by Bxf6 was described as "3 points of material worse off", and it is an even trade. The same sentences are on the Mistakes page and in puzzles, so those are fixed too.
**Considered:** Changing `lineOutcome`, which the tactic detectors use. They need the attacker's gain from one position, which is a different question, so they keep it.
**Trade-off:** The Mistakes page and puzzles don't know the move before the mistake. There, taking back a piece can still read as winning it.

## D-091: Every move in a review gets a comment about what it does

**Chose:** `moveFacts` reads what a move does from the board: takes back, attacks a loose or bigger piece, protects, castles, develops. `commentOnMove` adds what the numbers show: it answers the opponent's error, it is the only good move, or a named move was better and what that one does.
**Why:** In the four sample games 311 of 352 comments were one of three fixed sentences ("A decent move", "Almost as good as the best move", "The engine agrees"). Players complain about the same thing in Chess.com's coach.
**Considered:** Text written by an AI model (rejected in D-040: it can't be checked). Naming plans such as "improves the bishop" (a guess, so left out).

## D-092: The review starts with a story, phases and time

**Chose:** `reviewStory` tells the game in a few sentences in game order: the opening, your most expensive move, chances you didn't take, when it was decided, how it ended. The table has accuracy per phase and time per move. A chart shows the time spent on each move, with errors in red.
**Why:** A table of counts doesn't say what happened. One sample game was drawn by repetition with a 98% winning chance for the player, and the old review never mentioned it.
**Considered:** An estimated rating for the game, as Chess.com shows. One game says too little, and we have no data to fit it on.

## D-093: Book moves come from the Lichess opening names list

**Chose:** `apps/web/src/data/opening-names.json`, 3,865 positions built from [chess-openings](https://github.com/lichess-org/chess-openings) (CC0) by `apps/web/scripts/build-openings.mjs`. Every move up to the last named position is "Book". An error in a named line stays an error, so the review and the Mistakes page agree. The file is about 60 kB compressed and loads only with the review.
**Why:** 1. c4 got "A decent move. 1. d4 was a little better."
**Considered:** The Lichess opening explorer over the network (needs a service for every position, D-056).

## D-094: "Learn from your mistakes" in the review

**Chose:** Each of your errors, inaccuracies too, comes back as a question on the review's board. `judgeMove` checks the answer with a stricter rule than puzzles (`goodAnswer`: lose less than 10 points). There is a hint, the answer, skip, and a result list. It changes no puzzle rating or schedule.
**Why:** Finding the move yourself teaches more than reading it. Lichess has the same idea. We looked at how it behaves and wrote our own code.
**Considered:** Logging the attempts as puzzle attempts. You have just seen the game, so a solve says little about next week, and it would move the schedule.

## D-095: Engine lines play on the review's own board

**Chose:** Both lines of an error are buttons. A click, or the arrow keys, shows the position on the main board, and Escape goes back. The move played has its mark on its square. "Next key move" jumps between errors, great moves and the end of the known opening. The step buttons sit above the comment so they don't move, and the move list follows the current move.
**Why:** The better line was plain text. With 100 half-moves in a game, stepping through all of them to find five errors is slow, and the move list stayed at move 1.
**Considered:** Sending the player to the analysis board for lines (they lose their place in the review).

## D-110: Trends compare 20 games with 20, and Progress has four views

**Chose:** `WINDOW` in `packages/core/src/trends.ts` is 20 instead of 10. With 40 or more analyzed games in a time control, the last 20 are compared with the 20 before. With 80 or 200 games the player can also pick 50 or 100. With 20 to 39 games the list is split into two halves, and the page says it is an early look. Below 20 there is no comparison, only averages and how many more games to analyze. The charts show one dot per game and a moving average. The page has four views in the address (`?view=`): Trends, Opponents, Explore and Practice. A tile gets a color only when its change is clear. "Are old weaknesses coming back?" already used 20 games; its numbers are now per 20 games too.
**Why:** Haseeb asked for at least 20. The typical chance swing of an average shrinks with the square root of the number of games, so 20 games swing about 30% less than 10. The old page was one long column of tables, and red text on a 0.2 point change looked like bad news.
**Considered:** Requiring 40 games (a new user would see nothing for weeks). The tactics list on the trend card (removed: the weaknesses card shows the same numbers with practice counts).
**Not changed:** The first analysis run still takes the newest 10 games (D-080). That is about seeing puzzles within minutes, not about trends.

## D-111: Your opponents are the peers

**Chose:** The Opponents view compares the player with the opponents they met, in the same games, when the ratings were within 100 points. The engine already scored every position, so `gameFacts` (`packages/core/src/game-facts.ts`) judges both players' moves by one rule. Rows: accuracy (whole game and per phase), errors per 100 moves, chances taken, winning positions won, clock left. It needs 20 such games.
**Why:** Lichess's Tutor compares a player with a pool of players of about the same rating. We have no such pool. Lichess publishes free monthly game files, but they are Lichess games with Lichess ratings and Lichess's own analysis, so putting them next to Chess.com games at our depth would mix three differences into one number. The opponents are real, free, of about the same rating, and measured by the same engine at the same depth and time control.
**Considered:** Published averages by rating (the ones we found use another site, engine or accuracy formula). Asking users to share their stats with the server (needs consent and many users first).
**Trade-off:** It says how you do against the people you met, not against everyone at your rating. The page says so.

## D-112: Explore: one measure, split one way

**Chose:** Five measures (accuracy per move, errors per 100 moves, chances taken, seconds per move, score) and eleven ways to split them (phase, piece, time left, time spent, color, opponent strength, castling, ending, result, time of day, month). Ten ready questions pick a pair. The idea comes from Lichess's Chess Insights; the code is our own (theirs is AGPL). Each value is a ratio, and its spread is measured between games (`compareRatios`). A group stands out only beyond 2.5 standard errors with 10 games and 50 moves.
**Why:** All moves of a game share that game's good or bad day. Counting 800 moves as 800 independent facts would call most random differences clear; a test shows it. The bar is 2.5 instead of 2 because many groups are compared at once.
**Considered:** Filters on top of the split, as Lichess has (most cells would hold too few moves for one player). Storing the facts in the database (they are read in under a second for hundreds of games and kept in memory).

## D-150: Insights gets filters, more splits and "Look closer"

**Chose:** Explore is now called Insights and is closer to Lichess's Chess Insights. New splits: how you stood (win chance before the move), material, queens on or off, opening, side the opponent castled, game length. New measures: errors not punished, clock left. Any split can also be a filter, like "only endgames" or "only as Black". "Look closer" on a bar turns that bar into a filter and splits it again. The score shows wins, draws and losses. Questions and filters sit beside the answer. Old addresses (`view=explore`, `view=opponents`) still open.
**Why:** Haseeb likes Lichess's insights and wants them for his Chess.com games. D-112 left filters out because most cells would hold too few moves. The rule against small groups (10 games and 50 moves) already handles that: a thin bar is faded and never called clear.
**Considered:** Copying lila's code. It is AGPL and MoveTrace is GPL-3, so it is allowed with credit. But their insights run on a Scala server with MongoDB, and ours runs in the browser on other data, so there was no part to reuse. Only the idea is theirs.
**Trade-off:** With several filters you try many combinations, and some will look clear by luck. The 2.5 standard error bar makes that rarer, not impossible.

## D-151: Lichess averages by level, measured with our own engine

**Chose:** The Tutor (the old Opponents view) also compares the player with Lichess players of about the same level. The numbers are in `apps/web/src/data/lichess-levels.json`, made by `apps/web/scripts/build-levels.ts`: a random sample of rated games from database.lichess.org (CC0), per time control and 200-point band, analyzed with the app's own Stockfish file at depth 14 and judged by `gameFacts`. A straight line is fitted through the bands of each row. Both sides' uncertainty counts in the verdict.
**Why:** This changes D-111, which had refused Lichess numbers because engine, depth, site and rating would all differ. Analyzing the games ourselves removes engine and depth. The evaluations inside Lichess's files are not used: another engine setup, and only games that somebody chose to analyze.
The sample is 1,080 games, 45 per band, from the start of the September, October and November 2026 files, so all were played on the first day of a month. Where the bands scatter around the line more than expected, the uncertainty is widened. Clock left is not compared, because it depends on the exact time control.
**What stays approximate:** The rating. Chess.com ratings are turned into Lichess ratings with published averages of people who play on both (`rating-sites.ts`). One person can be far from that, so the page says "approximate" and the player can pick another band.
**Considered:** Asking Lichess's API for averages (it has none for this). A band alone instead of a line (one band swings by chance, so 1400 could look better than 1600).
**Trade-off:** The averages only fit analyses at depth 14. At another depth the page leaves them out and says why. If the engine file or a rule in `gameFacts` changes, the script has to run again.

## D-130: Deja vu ranks positions by points lost

**Chose:** The page lists repeated positions where it is your move, sorted by what your moves there cost. A move that loses 10 or more points of win chance (an inaccuracy or worse) is a slip. The cost is the win chance lost by all slips there, divided by 100, so 1.0 is one whole game. Positions you play well come after, and fixed ones come last. Early positions (before move 6) appear only if they cost something. The code is `packages/core/src/spots.ts`.
**Why:** The list was sorted by number of games, so the top was always normal opening theory with nothing to fix.
**Considered:** Sorting by your score in the position (a loss 40 moves later says little about this move). Counting only the stored mistakes, which start at a 20-point drop (a smaller error repeated ten times would be missing).
**Trade-off:** It needs analyzed games. The page says how many are not analyzed. The puzzle queue still uses the old list (`findRepeated`), because there "seen in 3 games" is the right question.

## D-131: One entry per line of play

**Chose:** Two positions are the same line when more than half of all their games are shared. The costliest one stands for the line. Other positions of the line that also cost points are listed under it as "Also going wrong on this line". Pawn structures are merged the same way.
**Why:** Eight moves of theory in the same 12 games gave eight rows for one thing to learn.
**Considered:** Merging any position whose games are all part of a bigger one. Then a whole opening would become one row, and a branch with its own mistake would disappear.

## D-132: Drills against the engine, kept apart from puzzles

**Chose:** A round is up to three moves from the position, with Stockfish answering. Each answer must lose less than 10 points (`goodAnswer`, the same limit that defines a slip), and a move that went wrong there in a game is never accepted. Three clean rounds in a row finish the drill; a miss or a hint starts the count again. (Since D-640 one right round is enough.) Results are one settings row (`drills`), carried by backups.
**Why:** Haseeb asked to replay a position until it is right several times.
**Considered:** Saving rounds as puzzle attempts (three solves in one minute would inflate XP and push the puzzle toward retirement, D-082). A new database table (one small row is enough, and no database version is needed).
**Trade-off:** Drill results are not synced to the account yet. (Since D-629 they are.)

## D-133: "Fixed" is decided by your games, not by the drill

**Chose:** After a slip, one or two right moves in later games say "Getting better", three in a row say "Fixed", and one slip opens it again. Each import remembers which games it added (`latest-import.ts`), and the page says for every old mistake that came up again: played right, same mistake again, or another mistake. After a drill it also shows how the games since then went.
**Why:** Doing it right in a drill is easy just after seeing the answer. A real game is the test.
**Considered:** Two in a row (someone who goes wrong half the time does that by luck one time in four). Games "since the last visit to the page" (depends on when you happen to look).
**Trade-off:** The first import has nothing before it, so there is no news then. New games must be analyzed first.

## D-140: The board is in the middle, with nothing under it

**Chose:** One layout component, `BoardStage`, for the review, the analysis board and the opening explorer. From 1280 px wide it has three columns: side, board, panel. The two outer columns are equally wide, so the board is in the middle of the window. The buttons, the engine line and the player names moved from above and below the board to beside it. The eval bar hangs outside the board's column. This replaces the layouts of D-052 and D-053.
**Why:** Haseeb asked for it after using Lichess. A laptop window is wide and low, so height limits the board, and every line above or below it made it smaller. On a 1366 x 650 window the analysis board grew from 358 to 544 px.
**Considered:** Lichess's own layout code (AGPL, and tied to their page; ours is about 200 lines of CSS). A handle to resize the board (the board already takes the height there is). Three columns on small laptops too (the side columns would be too narrow for the move tables).
**Trade-off:** Some things moved. In the review, the graph and the key moments are now left of the board, and on a phone they come last.

## D-141: Puzzles use the big board layout too

**Chose:** The Puzzles page uses `BoardStage` (D-140). The question, the buttons and the explanation are in the panel on the right. The filters and the training sessions are on the left. There is no eval bar, because it would give the answer away. Below 1280 px the filters fold behind a button, so the board keeps its height. On a phone the question is above the board: `useRoomBesideBoard` tells the page which of the two places to use.
**Why:** Haseeb asked for a bigger board in Puzzles as well.
**Considered:** Drawing the question twice and hiding one with CSS (a screen reader or a test could find both). Moving it with CSS grid alone (its row would get the height of the filters next to it).

## D-142: A mistake opens on the big board, and has its own address

**Chose:** Choosing a mistake replaces the table with the `BoardStage` layout (D-140): the explanation is on the right and a short list of the same mistakes on the left. The open mistake is in the address (`#/mistakes?id=...`), so the Back button returns to the table and a refresh keeps the mistake open. The table view, with its weak spots and filters, is unchanged.
**Why:** It was the last page with a small board, so every board page now looks and works the same.
**Considered:** Keeping the seven-column table under the big board (the board would be far from the row you clicked). Putting the filters beside the board too (they would push the list down; they are one click away in the table).
**Trade-off:** Each mistake you open is a step in the browser's history, so Back goes through them one by one. "Back to the table" goes there directly.

## D-160: Game phase is the main filter in Deja vu

**Chose:** Four buttons, All, Opening, Middlegame and Endgame, always visible on both tabs, each with its number of entries. The older filters stay folded under "More filters and sorting". A pawn structure is counted per phase: the Endgame button shows only the games, moves and points from the endgame. A position belongs to one phase, the one it was in the earliest time it was reached. The phase rule is the app's usual one (D-011). Pawn structures now start at move 6 like positions, not move 11, because the opening ends at move 12 and the Opening button would have been almost empty.
**Why:** Haseeb asked for simple phase filters to browse pawn structures. The same pawns often stay from the middlegame into the endgame, and what goes wrong there is a different thing to learn.
**Considered:** Putting each structure in one phase only (its cost would mix two phases). Removing the other filters (time control and opening are still useful, and they are out of the way). A phase drop-down (one more click, and no counts).
**Trade-off:** One structure can be listed under several phases, so the numbers don't add up to All.

## D-170: A puzzle is as long as its idea

**Chose:** `maxPuzzleMoves` reads the length from the engine's stored line. A mate runs to the mate. A line that wins material runs to the move that wins it (`ideaLength`), and only material the rest of the line never gives back counts (`heldGains`). A line that wins nothing asks for 3 moves at 85% or more, 2 at 70%, else 1. While the player follows the line, the opponent answers with the line's own moves and the puzzle runs to its end. The old stop at +6 only applies after another good move. The page now says "Move 1 of 3", not "up to 5". A mistake without a stored line (synced from another device) gets one before its puzzle starts (`preparePuzzle`).
**Why:** Haseeb saw long puzzles end after one move. Two causes, measured on 202 mistakes from 51 Lichess games (rated 800 to 1600), assuming the best move is always played: 22 of the 86 puzzles that promised more moves stopped after the first, because the position was already "won enough"; and 39 puzzles ended after one move although their idea needs two or more, mostly because length came from the win chance alone. One-move puzzles went from 138 to 104.
**Considered:** A higher stop limit (the fork would still end before the rook is taken in some positions). Lichess's rule, where only one move may be good at each step (much more engine work, and D-057 accepts every good move). Longer lines than 8 half-moves (more storage, and the tail of a line is searched less deeply).
**Trade-off:** 16 of the 202 puzzles got shorter, for example a five-move conversion after a piece already won. Attempts keep the length they were made with (D-074), so XP does not change.

## D-171: Solving a puzzle is a moment

**Chose:** On a solve the board glows and a check mark pops up over it for 1.4 seconds, then only the glow stays. A card beside the board says what you did ("You won a rook with a fork."), and what you played in the game with the win chance it cost. Each right move on the way gets a check mark on its square and fills a dot. Solves without help in a row are counted. With a hint or a second try the card is calmer. The text comes from `praiseFor`, which only claims material on the engine's line, where the next moves are known.
**Why:** The page said "Correct." in one word, below the prompt. Haseeb didn't notice that he had done well.
**Considered:** Sound (needs a setting and can annoy; easy to add later) and confetti (hides the final position). `prefers-reduced-motion` turns the animation off and keeps the glow.

## D-180: An explanation names material only when the better move keeps it

**Chose:** `explainMistake` now compares two lines: the one after your move and the better one. "You lose a knight" is said only when the better move avoids that loss. A single pawn counts only when the reply takes it at once. The captures right before the move are counted as one exchange, so the end of a rook trade is not a lost rook. It adds reasons the board proves: the piece was already attacked, your move stopped guarding it, or your move opened the line to it. Forced mates come from the engine's score. A deflection must win something after the guard was dragged away. When the line shows no reason, the text says so.
**Why:** Haseeb saw wrong explanations in the review. We read the notes for 243 errors in 26 real games. Of 119 "you lose ..." sentences, 44 were dropped and 17 changed. 22 more said "it gives up a better position" to a player who wasn't better. The labels themselves were fine: at depth 19, 66 of 68 mistakes, blunders and missed wins still lost 20 points or more.
**Considered:** A deeper search for every review (slow on a laptop, and the labels were not the problem). Text from an AI model (rejected in D-040: it can't be checked).
**Trade-off:** More errors now say "The engine's first moves don't show one clear reason." That is less helpful, but true, and you can play the position out (D-181). The rules were checked on the same games they were made with, so another kind of position can still surprise us.

## D-181: Every mistake can be played on the board, and the engine answers

**Chose:** "Try a better move" on every error in the review, the opponent's too, and on an opened mistake. The board goes back to the position before it. Your move is judged like in "Learn from your mistakes" (`goodAnswer`), then the engine plays its reply, also after a bad move. You can take back or play on. On the Mistakes page, moving a piece on the first position starts it as well. The live engine pauses meanwhile. Nothing is saved and no puzzle changes.
**Why:** Haseeb wrote that mistakes aren't playable. The boards there only showed positions. The one place to try a move was "Learn from your mistakes", behind the summary, and it never moved back.
**Considered:** A link to the analysis board (it doesn't judge or answer, and you lose your place). Making every review position playable (the board after an error has the other side to move, so a piece you grab would often not move).

## D-190: A puzzle answer must be about as good as the best move

**Chose:** One rule everywhere: a right answer loses less than 10 points of win chance (`goodAnswer`). Before, puzzles used the looser `keepsResult` (same result, less than 20 points), while the review and the drills already used 10. A move that keeps the result but loses more is now "playable, but there is a better move". It goes back, does not count as a miss, and does not use up the second try. Answers are checked at depth 16 instead of 12.
**Why:** We took 158 real mistakes from one player and checked 437 other moves with the full Stockfish at depth 18. The old check accepted 307 of them. Of those, 27 lost 20 points or more and 68 lost 10 to 20. It also refused 9 good ones. The new check accepts 241: 1 loses 20 or more, 25 lose 10 to 20, and no good move is refused.
**Considered:** Only the first choice of the engine, like Lichess (it refuses good moves). The 10-point rule at depth 12 (4 bad and 37 weak moves still pass). A limit of 15 points (more weak moves pass).
**Trade-off:** This narrows the MVP rule "accept every move that keeps the result". A check of another move takes about 0.3 seconds on the test computer instead of 0.04, and longer on a slow laptop. The engine's own move is still accepted at once.

## D-191: Weak spots are compared with something

**Chose:** A phase is a weak spot only when you make clearly more serious errors per 100 moves in it than your opponents did in the same games, against players within 100 rating points. Time pressure is one only when you err clearly more often under a minute than with more time. "Clearly" is the test the Tutor uses (`compareRatios`, D-112). The lines "N% of your mistakes are blunders" are gone. When nothing stands out, the page says so. Replaces the phase rule of D-085.
**Why:** For the test player the top weak spot was "the middlegame", with "strong evidence": 2.4 serious errors per 100 moves. The opponents made 2.7 there. The Tutor said "No clear gap" for the same games. Nearly everybody errs most in the middlegame.
**Considered:** The Lichess averages from the Tutor (they exist per level, but need a rating match, and opponents are the fairer comparison). Removing the list (the practice buttons are useful).
**Trade-off:** Fewer weak spots, and none about phases with few games. Tactics still count only your own mistakes, and the page says that. Comparing them needs the tactic of each opponent mistake, which we don't store yet.

## D-192: The home page says train as soon as there is something to train

**Chose:** With puzzles waiting, "Start training" is the main button and "Analyze the newest N games" the second one.
**Why:** With 1,390 imported games the page said "Step 2 of 3: analyze" while 120 puzzles were waiting. It would have said so until the last game was done.
**Considered:** Two cards (then nothing is the one next step).

## D-193: A page load doesn't replay every puzzle

**Chose:** `loadProgress` looks up a mistake only for attempts that have no kind and length saved (old ones, D-074). `themeCounts` remembers each puzzle's themes and gives the page a turn every 30 ms.
**Why:** The level chip in the header worked out the length of every puzzle by playing through its line, on every page load. With 2,622 mistakes the first screen took 3.7 seconds. Now it takes 1.1. Puzzles went from 8.2 to 2.0 seconds and the clock report from 3.2 to 0.3.
**Considered:** Saving the length with each mistake (a database upgrade, and it would go stale when the length rule changes). A web worker (more code for work that isn't needed).

## D-194: Ask the browser to keep the data

**Chose:** After an import with new games, call `navigator.storage.persist()`. Settings says whether the browser agreed.
**Why:** Without it a browser may delete a site's data when the disk is nearly full. Hours of analysis live only in the browser.
**Considered:** Asking on the first visit (Firefox shows a question, and there is nothing to protect yet).
**Trade-off:** The browser may say no. Safari can still delete the data after 7 days of use without a visit to the site. An account or a backup is the real protection.

## D-195: A tab that is older than the site reloads itself once

**Chose:** When a part of the app can't be loaded, the page reloads by itself (`update.ts`). It does this at most once a minute, not while offline and not while games are being analyzed. In those cases a message says what happened, with a Reload button. A `404.html` makes Cloudflare answer "not found" for a missing file.
**Why:** Each version has new file names. An open tab then asks for a file that is gone. Without a `404.html` Cloudflare sent the home page instead, and the browser refused it. We reproduced the error page this way. It is the likely reason for the two failures right after deploys on Dec 23, but we can't prove that.
**Considered:** A service worker (it can keep old files, but it is a known source of stale pages). A "new version" banner (needs polling, and nobody has to choose here).

## D-196: Imports that explain themselves

**Chose:** Blitz and rapid are both ticked at first (all four since D-400). When nothing new came and some time controls were not ticked, the message says so. A running import says "importing now", not "stopped early". Games that ended before the first move are skipped, and ones that are already here can be analyzed.
**Why:** Only rapid was ticked, so a blitz player got "No new games" with a wrong reason. Three of about 128 test games had no moves. Their analysis failed every time, so the app never said "All caught up".

## D-197: A new password signs out the other browsers

**Chose:** `POST /api/auth/password` deletes all other sessions of the user (`deleteOtherSessions`). The browser that made the change stays signed in.
**Why:** People change a password when somebody else may know it. That person stayed signed in for up to the session's full life.

## D-200: Error reports go to Sentry, without personal data

**Chose:** Sentry's free plan, for errors only. `reportError` (web: `apps/web/src/errors.ts`, API: `apps/api/src/errors.ts`) sends the message, the stack, the page or route, the version and the browser. `beforeSend` builds a new report from a short list of allowed fields, and `redact` (core) cleans the message. No breadcrumbs, no request data, no user, no IP address. Only the live site sends: the web app checks its address, the API needs `SENTRY_DSN`. Source maps are published, so a report shows the real file and line. API logs get the same cleaning.
**Why:** Errors were only written to the player's own console, so nobody saw them. A list of allowed fields is safer than a list of forbidden ones: Sentry 11 collects much more by default than version 10, and a new field can't leak by surprise. A failed database query even had the email address in its message.
**Found on the live site:** Sentry works out the sender's city from the connection, even when it may not store the IP address. An empty place in the report (`user: { geo: {} }`) stops that. Four variants were sent to the real service to find out.
**Considered:** Performance traces, logs and session replay (they record what a player does, and nothing asks for them yet). Uploading source maps (needs a secret in the Cloudflare build, and the code is public anyway). Our own table for errors (no grouping, no alerts, and it fails together with the database).
**Trade-off:** Ad blockers can stop the reports. The web part is 32 KB (compressed), loaded 3 seconds after the page. The API loads Sentry only at its first error, so healthy starts stay fast. Cleaning can remove a word that would have helped.

## D-201: Two copies of the API no longer run the migrations together

**Chose:** Migrations run while holding a Postgres advisory lock (`migrateAlone` in `apps/api/src/db/client.ts`). Previews of pull requests don't run migrations. The connection pool listens for errors. `sslmode=require` is written as `verify-full`.
**Why:** Vercel's error list for the last 7 days had two failed starts, on Dec 17 and Dec 22, both right after a deploy with a database change: "column already exists". Two copies had started at once and both ran the same migration. Tried against a real Postgres with three copies at once, ten times: 20 of 30 starts failed before, none after. Previews share the live database, so opening one could have applied a change that was not approved. The third error in the list was only a warning about `sslmode`, 74 times, which hid the real ones.
**Considered:** Running migrations in the build (then a build that fails later has already changed the live database). A lock on the connection (Neon's pooler can give the connection to someone else).
**Trade-off:** A start needs four more short questions to the database. Previews of a pull request with a migration show errors until it is merged.

> Changed by D-590: the build runs the migrations, so the lock is gone.

## D-202: The start of the app tries again too

**Chose:** A small script in `index.html` notices when the main file is missing. It reloads after 1, 2 and 3 seconds, then shows a message. The next start is reported to Sentry.
**Why:** D-195 helps only once the app runs. While PR 15 went live, Cloudflare answered with the new page, then the old one, then the new one. A page of one version can then ask for a file of the other, and the player sees an empty page. We saw the mixed answers. That they caused the failed loads on Dec 23 is likely, not proven.
**Considered:** Keeping old files in each new version (Cloudflare replaces all files, so the build would have to fetch the old ones). A service worker (see D-195).

## D-210: One look for every page, the club table

**Chose:** A green felt header, a pale quiet page, and the wooden board as the only strong thing on it. The gold dots of the logo mark the page you are on and count today's puzzles. One typeface, Archivo, in three widths: wide for titles, normal for text, narrow for the menu. A box is only for things you act on, like a form or the panel beside a board. All colors are variables at the top of `styles.css`, for the light and the dark theme.
**Why:** Pages were built one at a time and had drifted apart. Tabs looked different on three pages, and nearly everything sat in the same white rounded box, so nothing stood out.
**Considered:** A component library like MUI (a lot of code, and it brings its own look). A second typeface for titles (one more file to load). Keeping the system font (each computer has a different one, and the wider one on GitHub's test machine broke layout tests before).
**Trade-off:** The font has to be downloaded once. It is served from our own site, so no other company sees the visit, and `index.html` asks for it early so the text doesn't jump.

## D-211: The home page shows the puzzle that comes first

**Chose:** With puzzles waiting, the home page shows one position from the player's own games with "Find a better move for White". "Start training" opens exactly that puzzle (`?first=<mistake id>`). It is the most overdue review, or else the new mistake that cost the most.
**Why:** The old page described the training in words. A position from your own game says it at once.
**Considered:** Letting the player move the pieces on the home page (a second puzzle page to keep correct). A random position (then the button would open something else than the picture).
**Trade-off:** The first puzzle of a shuffled session is no longer random when you start from the home page.

## D-220: The same puzzle doesn't come back the same day

**Chose:** Five rules. A missed puzzle comes back after 1 day, not 10 minutes. While there are new puzzles, only every third one is a review (`REVIEW_EVERY`), and the home page starts with a new one. The same position from several games is one puzzle (`onePerPosition`), in the queue and in every count. A skipped puzzle goes to the very end for a day (`skips.ts`). A practice set leaves out what was tried in the last day, until nothing else is left. A puzzle you tried before has a "Review" badge.
**Why:** Haseeb kept getting repeated puzzles. The old rules did that on purpose: a miss was due again after 10 minutes, and D-081 put three reviews before each new puzzle. So every visit opened with the ones just missed. Skipping was not remembered at all.
**Considered:** Only longer gaps (skips and equal positions would still repeat). No reviews (then nothing you miss is ever learned). Counting a skip as a miss (it would lower the puzzle's ease, and you may just not feel like it).
**Trade-off:** Changes D-081: a pile of old reviews takes longer to work through. Skips stay in this browser and don't sync. Two positions that differ by one quiet move are still two puzzles.

## D-221: Auto-next after a solve

**Chose:** After a solved puzzle the next one opens by itself after 3 seconds. A switch turns it off, remembered in this browser. Any click, scroll or key during the countdown keeps the page where it is. A missed puzzle always waits.
**Why:** Haseeb asked for it. After a solve there is little to read. After a miss, the explanation is the useful part.
**Considered:** Moving on after a miss too (it hides the explanation). Moving on at once, like some puzzle sites (then the success message is never read). Off by default (few people would find it).

## D-230: The same mistake in nearly the same position is one spot

**Chose:** Deja vu also groups slips by move: the same move by the same color, at most 4 plies apart, on boards that differ in at most 8 squares (`sameMistakes` in `packages/core/src/same-mistake.ts`). Every other game counts as a visit when it came within 4 squares and the mistake was still possible. The usual move played where it is fine is neutral: a game, but not "played it right".
**Why:** I ran the page's logic on 1,345 analyzed games of four Lichess players rated about 1200 to 1600. Exact repeats held 0.2 to 1.4% of the points they lost, and most of the list was positions they already played well. One player went wrong with ...g6 in the Caro-Kann in 10 games, about 2 points, and the page showed nothing of it, because each position differed by a piece or two. With this rule the points found went from 0.8, 1.0, 2.6 and 2.2 to 3.6, 8.9, 3.7 and 4.2.
**Considered:** Pawn structure plus move (too wide: the pieces decide if the move works). 10 squares (more groups, but the positions start to be about different things). Comparing engine lines (they change with one tempo).
**Trade-off:** The best move can differ between the positions, so the page shows them one by one. "Nearly the same" is a rule of thumb, not chess knowledge.

## D-231: Mistakes first, and what goes well folded away

**Chose:** The list has four parts: repeated mistakes, went wrong once, fixed, and nothing went wrong. The last one is closed. The phase buttons count mistakes only.
**Why:** With real games, 65 to 83% of the old list needed no work. One slip in a position is not a habit, so it comes after the real repeats even when it cost more.
**Considered:** Hiding the good positions completely (some players want to see their openings hold up).

## D-232: Say why, and drill every position of the mistake

**Chose:** The page tells why the usual move is wrong, from the stored answer of the engine (`explainWrongMove`, the same text puzzles use), and what the better move does. A clean drill round moves on to the next position of the same mistake. After a miss the same position comes again.
**Why:** "g6 is wrong" teaches little. "The best answer is Nxf6#" teaches the pattern. Drilling one picture teaches the picture; changing it teaches the idea.
**Trade-off:** A drill is done after 3 clean rounds, also when the mistake has more positions than that. (D-640 asks each answer once.)

## D-240: The analysis is checked per level, with precision and recall apart

**Chose:** `apps/web/scripts/check-accuracy.ts` runs the app's analysis on random Lichess games of three levels and three time controls. The full Stockfish 19 judges flagged moves, near misses and fine moves. Results in docs/accuracy-check.md. The classifier's limits stay as they are.
**Why:** The old check had one player and looked only at moves that were already called mistakes. It could not say what was missed. 96% of the flagged moves are real mistakes, at every level. The missed ones are close calls.
**Considered:** Limits per rating (precision is about the same at all levels, so nothing to gain). A lower limit (finds more, but calls many inaccuracies mistakes). Running it in CI (an hour of engine time).

## D-241: Deja vu asks the engine before it says "same mistake" or "played it right"

**Chose:** Slips are one mistake when the boards differ in at most 4 squares, or at most 8 when the engine answers both the same way (`sameReason`). Another move in a nearby position counts as right only if the usual move would have been wrong there. The page asks the engine once per position, in the background, and keeps the answer in this browser (`apps/web/src/dejavu/move-tests.ts`). Changes D-230.
**Why:** Measured with 9 real players. At 7 or 8 squares the same punishment worked in about 21% of the pairs. And in 56% of the nearby positions the usual move was fine, so playing something else there proved nothing. "Fixed" was said too easily.
**Considered:** The same answer always (loses about a third of the good pairs within 4 squares). Counting only the exact position (hardly anybody would ever reach "fixed"). Checking during the analysis (slows down every import for a page that may never be opened).
**Trade-off:** Deja vu finds fewer points than before: 47 instead of 82 for these players. Most of what is gone was unrelated. The first visit checks for some seconds; until then those games count as "not checked". The answers are not in backups or sync, because any browser can find them again.

## D-242: Moves are compared by their squares

**Chose:** `readMove` reads the move from the two boards. Notation is only for showing.
**Why:** "Nd2" and "Nbd2" can be the same move, and "Nd2" can be two different ones. In 3,600 games, 23 pairs were missed and 6 were wrong. Few, but easy to get right. A group's move also has one spelling now, so the page counts "Nd2" and "Nd2+" together.
**Considered:** Speeding up the search for groups too. It takes 1 second for 3,600 games, and extra tricks brought little, so the code stays simple.

## D-243: A puzzle says what went wrong only afterwards

**Chose:** "You missed a win here" and the like appear once the puzzle is over.
**Why:** It tells what to look for. In a real game nobody does.
**Considered:** A setting (one more thing to decide, for little).

## D-244: A move that loses under 15 points is never a miss

**Chose:** `closeAnswer`: the move keeps the result, or loses less than 15 points. It goes back with "there is a better move". Adds to D-190; what counts as right stays the same.
**Why:** Of 240 moves counted as a miss, 12 were good according to the stronger engine, often because 32% to 26% crossed the line from "draw" to "loss". Of the 29 that lost under 15 points for the app, only 1 was really bad.
**Considered:** A deeper search for close cases (slower, and it only moves the line).

## D-250: Every weakness is compared with the opponents, tactics too

**Chose:** Each possible weak spot is a rate for both players of the same games: nine tactics, three phases, time trouble and winning games not won (`compareWeaknesses` in `packages/core/src/insights.ts`). It is a weak spot only when your rate is clearly higher. The newest 500 games against players within 100 rating points count. A missed mate counts only over moves where a mate was there.
**Why:** The page said "you leave pieces hanging" to nearly everyone, because it counted only your own mistakes. In one test the player had 17 and the opponents 41. That is not a weakness.
**Checked on:** 290 public Lichess games of four players, analyzed with our engine. With about 72 games each, none of them had a clear weakness. Opponents are picked to be as strong as you, so real gaps are small.
**Considered:** Averages for a rating level (needs a new analysis of many games for each tactic). A lower bar for "clearly" (then chance would name weaknesses).
**Trade-off:** Most players see "nothing stands out" until they have many games. With 14 comparisons, one can still look clear by chance now and then. Naming the opponents' tactics takes about 25 to 60 ms a game, once. The result is saved with the game, in the browser only.

## D-251: One recommendation on the home page

**Chose:** The top of the home page names one thing to work on, why, how much evidence there is, whether it gets better, and one button to the exercise. `pickPriority` compares two kinds in the same unit, game points per 20 games: a weakness against the opponents, and a mistake you repeat in the same position. The bigger one wins. After ten puzzles of it in a day, or a finished drill, the page goes on. The full list of weak spots moved to the Mistakes page. The session "Tactical weakness" is now "Training priority" and opens the same exercise.
**Why:** Weak spots, Tutor, Insights and the sessions each gave their own advice. A player should get one answer.
**Considered:** A new coaching page (one more place with advice). Merging Weak spots into the Tutor (the Tutor compares results, not mistakes to practice).
**Trade-off:** The two costs are not quite the same. A weakness counts only what you lose more than your opponents, a repeated mistake counts all of it. Points are win chance lost, which is an estimate. With thousands of games the first visit needs some seconds, so the page shows the daily puzzle until the answer is ready.

## D-252: Your last 7 days, inside the app

**Chose:** A short part on the home page: games and results, puzzles solved, both next to the week before, and old mistakes that came up again, right or wrong. One line names what improved most, only when the change is clear.
**Why:** A weekly summary shows if the work leads anywhere. It gives no advice, because the top of the page does.
**Considered:** An email each week (needs an email service and permission to write). Calendar weeks (on Monday the page would be empty).

## D-253: Does practice show in later games?

**Chose:** Take every position where you once went wrong. Look only at the later games that reached it again. Compare those after you practiced it with those without practice in between (`carryOver` in `packages/core/src/priority.ts`). It says "better" only with 10 games on each side and a clear difference. The home page also shows the rate of the current weakness before and after you started to practice it.
**Why:** Solving a puzzle twice proves that you remember the puzzle. The goal is to play better.
**Considered:** Comparing with the mistakes themselves. That always looks like progress: a position is on the list because it went wrong, so the next time is better by chance alone.
**Trade-off:** This is no experiment. You choose what to practice, and you learn in other ways too. So the app says what happened, not that practice caused it.

## D-260: The account is read in pages, by revision

**Chose:** Every upload gets a number from one Postgres sequence, and each row it writes stores it as `revision`. `GET /api/sync/changes` returns up to 1,000 rows of each kind after a cursor. The browser writes each page and the new cursor in one transaction. A restore is the same thing without a cursor. Large restores show how far they are, and one that broke off goes on from its last page. The app also asks for changes when it opens and when you come back to the tab after 5 minutes.
**Why:** `/api/sync/state` sent everything in one answer, and only after a login. With 30,000 mistakes, 18,000 reviews and 36,000 attempts that was 17.7 MB. Vercel stops answers above 4.5 MB, so such an account could not be restored at all. The browser needed 59 seconds; now 12, and the largest page is 0.4 MB (both measured on the same machine with a local Postgres). A second device that was already signed in never got the first one's progress.
**Considered:** Page numbers (rows move between pages while you read). One counter per user (then the same number means different things in two accounts used in one browser). Sending changes live over a socket (Vercel functions don't keep connections open).
**Trade-off:** What a device uploads comes back to it once, and is skipped. A mistake archived on one device is not removed from another that already has it (fixed in D-273). `/api/sync/state` stays for a while, for pages opened before the update.

## D-261: Reviews are settled by version, not by clock

**Chose:** A device sends the revision its review was built on, and a random id for the browser (`settleReview` in `apps/api/src/routes/sync.ts`). If the server still has that revision, or the stored review came from this same browser, the new one is taken. If not, both devices practiced the puzzle without knowing of each other, and the more careful state wins (`mergeReviews`): not retired, then the shorter streak, then the earlier date.
**Why:** The time on the device decided before. A phone whose clock runs ahead would win every time. Being careful is cheap: one extra look at a puzzle. A puzzle retired by mistake never comes back.
**Considered:** The server's time of arrival (then the device that syncs last wins, also with old progress). Replaying all attempts of both devices (attempts carry the same device clocks, and extra practice would have to be told apart).
**Trade-off:** When both devices solved the puzzle, only one solve counts for the schedule. All attempts are still kept, so XP is right. Rows from before this change, and old open pages, still compare clocks once.

## D-262: Expired sessions are cleared at login

**Chose:** `createSession` deletes expired sessions first, with an index on `expires_at`. The daily timer in `server.ts` is gone.
**Why:** The timer never ran on Vercel, because there is no server that stays on. Sessions are only added at a login, so that is also where cleaning keeps the table small.
**Considered:** A Vercel cron job (one more public address, one more secret, and only for one host).
**Trade-off:** Without logins, old rows stay. They are refused anyway.

## D-263: Login limits are counted in the database

**Chose:** The routes with their own limit (sign up, log in, password, Google) count in a `rate_limits` table (`apps/api/src/rate-limit.ts`). The general limit of 300 requests a minute stays in memory. The key is a hash of the route and the IP address, made with `PROXY_SECRET`.
**Why:** Vercel can run several copies of the API, each with its own memory, so "10 a minute" became 10 per copy.
**Considered:** Redis from Upstash (one more account and one more service that can fail). Vercel's firewall (its settings live outside the code). Counting everything in the database (a write for every request).
**Trade-off:** One more short query per login. If the database is down the limit fails too, but then nobody can log in either.

## D-264: Cookies are HTTPS-only unless switched off

**Chose:** `COOKIE_SECURE` is `true` when nobody sets it. `.env.example`, `compose.yaml` and the browser tests switch it off for plain http.
**Why:** The live site had it on; checked on Dec 23 in a real answer (`Secure` on the cookie). But forgetting it on a new host would have failed silently, and the README did not mention it.
**Trade-off:** A local setup without `.env` can't log in with Safari over http.

## D-270: The position says whose move it is

**Chose:** The side to move is read from the position (`sideToMove`, `moverOf`, `firstMoverOf` in `packages/core/src/classify.ts`), nowhere from "even ply is White".
**Why:** A game can be set up with Black to move. The analysis then gave every move to the wrong player: Black's blunder was not found, and accuracy went to White.
**Considered:** Refusing such games at import (they are real games, and the fix is small).
**Trade-off:** None that we know of. Normal games give the same result as before.

## D-271: Clock advice uses the time before the move

**Chose:** `clocksBefore` gives the time a player had when their turn began: what their last move left, or the base time for the first move. A mistake keeps it as `clockBefore`. The clock report, the filters, the time-trouble weakness and the explanations use it. The old `clockSeconds` (left after the move) stays.
**Why:** With 40 seconds, thinking 35 and then losing a piece was counted as "a mistake with 5 seconds left". The decision was made with 40. In 393 of 7,785 moves checked (5%) the move changes group, and the error rate under 10 seconds goes from 7.3% to 6.4%.
**Considered:** Only changing the words on the page ("left after the move"). That is honest, but it answers a question nobody asks.
**Trade-off:** The Insights metric "clock left" stays on the time after the move, because the Lichess averages it is compared with were measured that way. A mistake that comes from the server without its game has no value until that game is imported and analyzed.

## D-272: One game, two players

**Chose:** A stored game is one player's view. The first player imported keeps the id `chesscom:7`. The other gets `chesscom:7@name`. The server never sees the "@": it keeps games per account already, and a move has only one player, so `chesscom:7:12` names one mistake (`apps/web/src/account/view-ids.ts`). `settleOldGames` puts old mix-ups in order once, in the background.
**Why:** The id was the game alone. Importing the opponent overwrote your row, and your mistakes stayed behind in the opponent's game.
**Considered:** The account in every id (this renames every game, puzzle, review and attempt a player has, in two databases). A database upgrade in place of a background repair (if an upgrade fails, the app can't open the only copy of the games).
**Trade-off:** Two forms of id. Which player has the plain one depends on who was imported first, so a backup translates its ids on import. Backups are version 4 now; versions 1 to 3 still import, but an older copy of the app can't read version 4.

## D-273: An older analysis never replaces a newer one

**Chose:** The server compares `analyzedAt`. An upload from an older analysis is refused as a whole, and the answer (`newer`) holds the stored mistakes, so that device catches up at once. Mistakes that a new analysis dropped are sent to other devices too, when they ask with `archived=1`. A time in the future is cut to now.
**Why:** The last upload won. A phone with last month's analysis could bring back old mistakes and archive new ones. Also, a mistake dropped on one device stayed on the others for good.
**Considered:** A revision per game, as for reviews in D-261. It is stricter, but two analyses can't be merged, so all it could say is "conflict", and then the newer analysis is the one to keep anyway. Merging both sets (then dropped mistakes come back).
**Trade-off:** This does trust device clocks a little. `analyzeGame` always picks a time later than any analysis it knows of, so a slow clock can only lose against an analysis it has not seen. After catching up, Insights on that device still read its own engine scores, because those are never synced.

## D-274: The engine hears the whole story, and a finished repetition is a draw

**Chose:** The analysis and the game review send the moves since the last capture or pawn move with each position (`positionHistories` in `packages/core/src/repetition.ts`). If the game ended on a threefold repetition or the fifty-move rule, the app scores the final position as 0.00 itself (`drawAtEnd`) and the explanation names the rule. Older analyses stay. The Games page offers a new one, only for games that come back to a position.
**Why:** A position alone doesn't say how often it was on the board. In 39 public games that ended by repetition, knowing the history changed the mistakes in 12. Sending the moves is not enough: in 7 of the 39 the engine still called the final position clearly winning, because it scores the moves that could follow, and the game is over. One of our four sample games shows it: 91 half-moves in, a rook check threw away a win by repetition, and the app never said so. In the other three, which repeat nothing, not one score changed.
**Considered:** Analyzing every game again (about 9 in 10 never repeat a position, so nothing would change). Doing it without asking (it takes the computer's time, and mistakes can change).
**Trade-off:** Puzzle answers and the analysis board still look at the position alone. A puzzle answer that repeats moves can pass there; the move from the game can't. The reason for a draw is sent to the account since D-278.

## D-275: Sacrifices are checked with known puzzles

**Chose:** `apps/web/scripts/check-sacrifices.ts` takes Lichess puzzles with the theme "sacrifice" and asks if the app would call the right move a mistake.
**Why:** The accuracy check of D-240 uses random games, and sacrifices are rare there. Result on Dec 23, 2026: 300 sacrifices, 295 of them the engine's own choice, none called a mistake or an inaccuracy.
**Trade-off:** These sacrifices all win something within a few moves. A long-term sacrifice, for an attack or a better position, is not covered.

## D-276: Libraries in their own file, heavy sums after the first screen

**Chose:** The build puts React and Dexie in a `vendor` file (`apps/web/vite.config.ts`). The engine pool and the training priority load when they are needed (`apps/web/src/home/plan.ts` has the small part the home page shows, `priority.ts` the sums).
**Why:** One file of 551 kB changed with every update, so every visitor downloaded all of it again. Now the app's own file is 218 kB (76 kB compressed), and the 316 kB of libraries stay in the browser's cache until we update them. A first visit downloads about the same as before (174 kB compressed, it was 180).
**Considered:** Letting the bundler split by itself (29 small files for one screen). Loading chess.js later (a database upgrade needs it, and an upgrade can't wait for a download).
**Trade-off:** `packages/core` is one entry, so parts that only later pages use still come with the first file, about 45 kB. Splitting that package would make every import longer to write.

## D-277: Measured and left alone: puzzle order, reports, checkpoints

**Chose:** No change to three things the second review called slow.
**Why:**

- _Puzzle order_: `shuffledOrder` takes 2.5 seconds for 10,000 puzzles. But the app first picks at most 300 (`SESSION_SIZE`), and 300 take a few milliseconds. With 10,000 mistakes in the test library, the whole queue takes 60 ms.
- _Reports_: they do read every saved analysis. With 2,000 games that is 0.1 to 0.2 seconds each, and 0.6 for the move facts the first time.
- _Checkpoints inside a game_: a game takes about 6 seconds, and finished games are saved. A checkpoint would save a few seconds, rarely.

**Trade-off:** The numbers come from a test database in Node (`apps/web/test/scale.test.ts`), not from a phone. If a report feels slow with a real library, start there.

## D-278: The engine's lines are synced with each mistake

**Chose:** A mistake is sent with its best line, the line that punishes it, and the rule that drew the game (`best_line`, `refutation_line`, `drawn_by`). The lines are text with spaces in between, at most 8 moves.
**Why:** On a new device a puzzle had only its first move. The app had to search the rest with the engine when you opened it, and until then the puzzle could be shorter than on your first computer.
**Considered:** Syncing whole analyses (every position of every game, about 50 times more data, and only Insights would use it).
**Trade-off:** Mistakes already in the account get their lines only when their game is sent again. Until then the app searches them as before. If an old browser tab sends a game, its lines are cleared, because they could belong to an older best move.

The other parts of the review's training phase were there already: whether practice shows in later games is D-253, and other good answers are D-190 and D-244. New tests cover answers that save a draw, and lines that end early.

## D-279: Five groups in the menu, addresses unchanged

**Chose:** Home, Games, Training, Insights, Settings (`GROUPS` in `apps/web/src/ui/nav.ts`). The pages of the group you are in follow in the same row. On a phone the menu shows all pages under their group. No address changed, so old links and bookmarks work.
**Why:** Nine equal links told a new player nothing about where to start. The clock report was not in the menu at all.
**Considered:** A second row under the header (it takes about 45 pixels from the board on a laptop, see D-140). Menus that open on hover (hard on touch screens and with a keyboard). New addresses such as `#/training/puzzles` (they would need redirects forever and gain nothing).
**Trade-off:** A page of another group is now two clicks away. The number of waiting puzzles shows on "Training" while you are elsewhere. With the Tab key, a group's pages come right after the group, although they are drawn at the end of the row.

The review also asked for sample sizes next to advice. The advice on the home page has them already ("Measured in 40 games", D-251).

## D-280: The app opens without internet, with a small service worker of our own

**Chose:** `apps/web/src/sw.ts`, about 100 lines. The build writes it to `/sw.js` with the list of this version's files. After the first visit the browser saves all of them (about 3 MB, the engine is most of it). The page always comes from the site when there is a connection. The saved page is used only when the request fails. Files in `/assets` come from the saved copy first. `/api` is never touched. This replaces D-069.
**Why:** The data was already in the browser. Only the page was missing. The fear in D-069 and D-195 was being stuck on an old version, and "network first" for the page rules that out. (Since D-622 the app starts from the saved page, and a reload asks the site first.) The worker also helps with updates: it keeps the version before, so a tab that is still open finds its old files.
**Safe updates:** A version is saved completely or not at all. If the page and the files belong to different versions in the middle of a deploy (D-202), nothing is saved and the browser tries again later. The saved answers keep their COOP/COEP headers.
**Considered:** vite-plugin-pwa (it does far more than we need, and the rules above would still have to be configured and tested). Saving only what the player has opened (then a page they never visited fails offline, with no warning).
**Trade-off:** On a very slow connection that doesn't fail, the page waits for the site as before. Each update downloads the changed files once more in the background. To remove the worker one day, publish a `/sw.js` that unregisters itself; only deleting the file is not a clean way out.

## D-281: Old backups are tested as they were written

**Chose:** Tests that restore version 1, 2 and 3 backups with an analysis from before D-271 and D-274. They check that nothing is lost, that the missing clock is filled in, that the old judgement stays, and that the app offers a new analysis where the new rules matter.
**Why:** A backup is opened when something has gone wrong. The analysis rules changed several times since the first version, and a browser that is up to date has already done its one-time repair, so the restore has to do it itself. It did; now a test keeps it that way.
**Considered:** Analyzing every restored game again (hours of work for the player, and only about 1 game in 13 can change).

## D-300: Lichess puzzles come with the app as plain files

**Chose:** 20,665 puzzles from Lichess's public puzzle set (CC0), in 140 small files: 14 themes, 10 rating bands, up to 150 puzzles each (`apps/web/public/lichess-puzzles`, made by `scripts/build-lichess-puzzles.ts`). The browser downloads the two files around the player's level, about 25 kB. Taken are puzzles with a settled rating, at least 300 plays and at least 85 popularity points of 100. No puzzle is in two files.
**Why:** A weak spot often has three or four own mistakes. After a few rounds you know them by heart, and then you train memory. The same idea in new positions trains the idea.
**Considered:** All 6.2 million in Postgres (300 MB compressed, too much for the free plan, and it needs a server for each puzzle). Lichess's puzzle API (depends on another site, and it would learn who trains what). The player's own puzzles only (the reason above).
**Trade-off:** 1.8 MB in the repo. About 300 puzzles per theme and level; after that the page says that they are done. They need internet, so they are not in the offline set.

## D-301: Own mistakes first, Lichess second

**Chose:** Lichess puzzles have their own page (`#/puzzles?lichess=fork`). Links to it are next to a weak spot, after a session, above the session list, and on the home page when nothing else waits. They give no XP, don't count for the daily goal, and change neither the puzzle rating nor any review date. The theme is the weak spot that costs the most (D-250). If no weak spot is clear, it is the tactic that cost the most points in the last 100 analyzed games, and the page says that this is not a weak spot.
**Why:** The app is about the mistakes you repeat. If other puzzles gave the same XP, the easy way to a streak would be to never look at your own mistakes.
**Considered:** Mixing them into the daily queue (then nobody knows which are their own). XP for them (above, and every server table for attempts expects a mistake behind each puzzle).
**Trade-off:** Practice here is not synced to the account. A backup carries it, as with the Deja vu drills. (Since D-629 the account has both.)

## D-302: A level of its own on Lichess's scale

**Chose:** The practice has its own Glicko-2 rating. It starts from recent Chess.com ratings, moved to Lichess's scale (`approximateLichessRating`), with a wide deviation. Each next puzzle is picked after the last one is rated, 100 points below the level, so about two of three get solved. Quick tactics are 250 below. A missed puzzle can come back after a day.
**Why:** The puzzle rating of own mistakes is an estimate on the Chess.com scale (D-058). Lichess's puzzle ratings are measured from real tries on another scale. One number for both would be wrong for both. In a simulation of 30 players who start 400 points off, the level is on average within 80 points of the real one after 30 puzzles.
**Considered:** Fixed easy, normal and hard levels (the player has to guess). Using the puzzle rating with a fixed offset.
**Trade-off:** Two numbers. The second one is shown only at the end of a set.

A wrong move is checked by the engine only to say why it is wrong. If the engine finds it nearly as good, it doesn't count as a miss, as with own puzzles (D-244).

## D-320: The big sums run in a worker

**Chose:** The home page shows its top part from a quick read that opens no analysis (`loadHomeStart`). Everything that reads all games runs in one Web Worker (`apps/web/src/data/heavy.ts`): the headline numbers, the training priority, the week, the comparison with opponents and "does practice show in later games". If the worker fails, the same code runs on the page.
**Why:** With 2,300 real games, on a page slowed down three times, the page was empty for 3 seconds and then froze for up to 3.7 seconds at a time. Now the top shows after 0.6 seconds and nothing freezes.
**Considered:** Saving each game's numbers in a new table (a database upgrade, and one more thing that can be out of date). Doing the sums on the page in small steps (some are one long search, and the page still gets slower).
**Trade-off:** The worker is a file of its own that repeats part of the code (about 190 kB, loaded after the page). It stops after a quiet minute to free the memory. Deja vu and the Games page still do their own sums on the page.

## D-321: An engine line is played once

**Chose:** `replay` in `packages/core/src/tactics.ts` plays a line once and keeps the positions for as long as the line itself is in use. All tactic checks read from it.
**Why:** Naming tactics was the slowest part of the first visit, and six checks each played the same line again. It is about four times faster. The labels of 1,412 errors in 450 real games are exactly the same as before.
**Considered:** Another chess library (the legal moves would have to be proven equal everywhere).

## D-322: Tactics are named during the analysis

**Chose:** `analyzeGame` saves the tactics of both players with the position keys. The home page only does games from before this change.
**Why:** The work was left for the first visit of the home page after an analysis, when the player is waiting.
**Trade-off:** A few milliseconds more per analyzed game, which takes many seconds anyway.

## D-323: The last advice shows at once

**Chose:** The training priority is saved with a short stamp: how many games, analyses, mistakes and tries there are, the last drill, the account, the day and the version of the app. If the stamp still fits, the home page shows the saved advice right away. It is worked out again on every visit.
**Why:** Nothing changed since the last visit in most cases, but the page showed "Finding what to work on" each time.
**Considered:** Trusting the saved advice and not working it out again (a new analysis with the same number of mistakes would go unseen).
**Trade-off:** In that rare case the advice changes some seconds after the page opens.

## D-324: Silence is a failure too

**Chose:** After 10 seconds of "Loading..." the page explains and offers a reload, and sends a report. When the site doesn't answer within 5 seconds, the service worker opens the saved page.
**Why:** A few page loads hung on Dec 23. We could not make it happen again, so no cause is proven. A bad connection often gives no error, and before this change such a page waited forever.
**Considered:** Reloading by itself (if the cause is the connection, it would interrupt a load that is nearly done).
**Trade-off:** With a very slow connection, an update can show one visit late.
**Since D-622:** The 5 seconds only count for a reload. A normal start doesn't wait for the site at all.

## D-340: Settings is one page with six sections

**Chose:** Account, Training, Appearance, Games and analysis, Your data and About, all on one page. Every setting is a row: what it does on the left, its control on the right (`Row` in `apps/web/src/settings/parts.tsx`). On a laptop the links to the sections stay in view, and `#/settings?section=data` opens the page at one of them. What a button did is said in its own row. Before something is deleted the page itself asks, and says what goes and what stays. "The server doesn't answer" is a login state of its own (`login.ts`).
**Why:** The old page had one line for all messages, in the Account box at the top. If you deleted your account at the bottom, the answer came out of sight. Without internet the page showed a login form to a player who was logged in. And you could not see how much is saved, or when you made the last backup.
**Considered:** Tabs, or a page for each section (the browser's own search would then find only what is on the open tab). A "Saved" note after every change (one sentence at the top says it for all of them). The browser's own confirm box (there is no room in it for a button that exports a backup first).
**Trade-off:** The page is longer. On a laptop, without an account, it went from about 1,870 to 2,550 pixels. That is why the links stay in view.

## D-341: The look of the board is a choice, saved in the browser

**Chose:** Four boards (wood, brown, green, gray), letters and numbers at the edge or not, dots on possible moves or not. `prefs.ts` keeps them in localStorage, together with the older choices for auto-next and the live engine. Beside them is a real board with a mate in two from 1858, where you see every choice at once.
**Why:** Many players know the green board from Chess.com or the brown one from Lichess. localStorage answers at once, so the board has the right colors when it first shows. IndexedDB answers a moment later, and the board would change in front of you.
**Considered:** Syncing them to the account (a phone and a laptop may differ, and it needs a database change). More piece sets (each is another download, and some licenses don't allow it). A picture instead of a real board (it can't show the dots).
**Trade-off:** There is no blue board, which other chess sites do have. No blue is a rule of this design.

## D-342: Removing a Chess.com account keeps your tries

**Chose:** "Remove" takes one Chess.com account out of this browser and, when you are logged in, out of your Movetrace account: its games, their analysis and its puzzles. Your tries at those puzzles stay. The server goes first (`DELETE /api/sync/accounts/:username`). If it can't be reached, nothing is removed.
**Why:** The level and the streak are counted from the tries. An account you no longer play on should not take your streak with it. On the server a try needs its puzzle and a puzzle needs its game, so those rows stay as history. They are marked as removed and no browser gets them.
**Considered:** Deleting the tries too (the reason above). Only hiding the account (its games would still count in Deja vu and in every number).
**Trade-off:** Your other devices keep the account until you remove it there too. If such a device sends one of its games again, the account is back.

Two new indexes made this fast enough. Removing 3,000 games took 2.2 seconds, because for each deleted puzzle Postgres looked through all reviews and tries. Now it takes 0.13 seconds.

## D-343: Log out everywhere else

**Chose:** `GET /api/auth/me` also says in how many other browsers you are logged in. One button ends all those sessions (`POST /api/auth/logout-others`).
**Why:** A lost phone stays logged in for weeks. Until now you had to change your password to stop that.
**Considered:** A list of devices with their name and place. The server would have to save the browser and the internet address of each login, and it should not know that about you.

## D-344: The browser knows which account has its data

**Chose:** The browser remembers who logged in last (`syncUser`). If somebody else logs in and there are games or puzzles here, Settings asks: add them to this account, or leave them out. Until the answer, nothing from before is sent. After "Delete my account" everything goes back into the queue, so a new account gets it.
**Why:** A change leaves the sync queue once an account has it. The app read an empty queue as "everything is synced", whoever was logged in. After a login to a second account it said exactly that, while the second account had no puzzles at all. If you then cleared the browser, they were gone.
**Considered:** Sending everything to whoever logs in (on a shared computer your games would land in someone else's account). Emptying the browser at every logout (one wrong click would cost hours of analysis).
**Trade-off:** A browser that logged out before this update doesn't know who was there. It can't ask the first time.

## D-345: Clearing the browser logs out first

**Chose:** "Clear this browser" ends the session on the server, then forgets the Lichess login, every choice and the database. If the server can't be reached, nothing is deleted and the page says so. The question says how many games and puzzles go, what is not in your account yet, and how long the analysis would take again. It has a button to export a backup first.
**Why:** The login cookie is httpOnly, so the page can't delete it. It stayed, and at the next visit the app was logged in and brought the puzzles back. On a computer that isn't yours, that is the opposite of what you asked for.
**Considered:** Deleting first and logging out after that (if the second step fails, you think you are logged out and you are not).
**Trade-off:** While you are logged in and without internet, this button can't do its work. The browser's own "clear site data" still can.

## D-346: New games when the app opens, if you want it

**Chose:** A setting with three values: do nothing (as before), get my new games, or get them and analyze them. Chess.com is asked at most once an hour, only for accounts that already have games here, and by one tab only.
**Why:** After an evening of games, opening the app always started with the same two clicks. It is off at first, because it sends a request to Chess.com, and an analysis keeps the computer busy.
**Considered:** Asking every few minutes while the app is open (you play first and come here after that). Doing it on the server (it would need everybody's Chess.com name, and send all requests from one address).

## D-360: One Chess.com account at a time

**Chose:** With two or more accounts, the app shows one of them. An import of one account switches to it, if you are on Home, Games or Import. If you never chose, the app picks the account with the most games. "All accounts" is still in the list, but only when you ask for it, and then it stays. This changes the default of D-078. The tiles on Home and Games say whose numbers they are. The level of the first puzzle and "Your last 7 days" now follow the account too.
**Why:** The filter existed, but it started at "All accounts" and nothing said so. After importing a second account, every number was a mix of both. A practice account often has another rating and other openings, so the mix fits neither.
**Considered:** A separate database per account (your level, streak and login would split too, and the saved games would have to move). Asking after each import (one more question, with nearly always the same answer).
**Trade-off:** XP, level, streak, daily goal and puzzle rating stay shared, because the same person solves the puzzles. If an import ends while you are at a puzzle, the app doesn't switch, so the puzzle isn't lost.

## D-361: The server says which account a puzzle is from

**Chose:** `/api/sync/changes` sends the Chess.com name with each mistake, and the browser keeps it in `account`. A browser that read its puzzles before this, and has two accounts, reads them once more.
**Why:** On a new device the puzzles come back without their games, and only the game said whose they were. With one account shown at a time (D-360), those puzzles would show under neither.
**Considered:** Showing puzzles without an owner under every account (that is the mix again). An upgrade of the browser's database (the browser doesn't know the answer, only the server does).
**Trade-off:** One full read for browsers with two accounts and puzzles without games. The normal read runs first, because only that one names the puzzles that were taken away.

## D-370: A deep scan for one game, at depth 18

**Chose:** A button in the game review. It searches every position of that game to depth 18 with two lines, and stops a position at 3 million nodes. Same engine file as the normal scan.
**Why:** Measured on 216 moves that a stronger engine had judged (`check-accuracy.ts depths`). The normal scan finds 81% of the real mistakes. Depth 16 finds 88%, depth 18 92%, depth 20 92%. Depth 20 takes twice as long as 18 and finds no more.
**Looked at:** Lichess gives each position a number of nodes that depends on the job: 5 million for official broadcasts, 1 million when you ask for an analysis, 100,000 for its Tutor. So there too, the many games get the quick scan and the one game the deep one. Its new local analysis has a quality slider, a time estimate and a warning to keep the tab open. En Croissant lets you choose depth, time or nodes per report. Chesskit and WintrChess have one depth setting for everything (WintrChess with an optional time limit). Only ideas were used, no code.
**Considered:** A quick scan below depth 14 (it would miss more). A depth slider (one more thing to understand, and the measurement gives the answer). The full 99 MB engine (too large for Cloudflare Pages, which allows 25 MB a file, and a long download). Searching from the last move back, as Lichess does, or giving the engine more memory: on two games neither made it clearly faster.
**Trade-off:** About six times the work of the normal scan. A minute or two on a laptop.

## D-371: The deep scan runs outside the page and never swaps the review by itself

**Chose:** The scan lives in `engine/deep.ts`, like the analysis run. You can leave the review, the header shows the progress, and one scan runs at a time. When it is done, a button shows it. From the next visit on, the deep scan opens first.
**Why:** It takes minutes, so nobody should have to wait on one page. If the review changed by itself, a question in "Learn from your mistakes" could turn into another one while you think.
**Considered:** Blocking the page with a progress bar like the first review (too long). Several scans at once (each already uses all engines you allow).
**Trade-off:** Closing the tab ends the scan. Finished positions are kept only while the tab is open.

## D-372: The deep scan doesn't change stats, mistakes or puzzles

**Chose:** It is saved in the review's own row (`gameReviews`, field `deep`), and only the review reads it. The review lists the moves where the two scans disagree.
**Why:** Stats compare games, so all games need the same scan. A game with a deep scan would show more mistakes than the others only because we looked harder. A puzzle that disappears would also take its schedule with it.
**Considered:** Replacing the normal analysis (unfair stats). A switch for it (hard to explain).
**Trade-off:** The Mistakes page can call a move a mistake while the deep scan says it was fine. The move's note in the review says so. The deep scan isn't synced or in a backup, because it can be made again.

## D-380: Play a line yourself on the board

**Chose:** After a puzzle, and for each error in the review and on the Mistakes page, a button "Play these moves yourself". You move for the side that starts, and the other side answers with the line's own moves. A wrong move goes back and can be tried again. Moving a piece does the same without the button, when the position on the board belongs to a line.
**Why:** Haseeb had to click move buttons (e3, f4) to see the right moves. Playing them is closer to a real game than reading them.
**Considered:** A button that plays the line by itself (you only watch). Asking the engine about every move (that is "Try a better move", D-181; here the line is known, so it answers at once).
**Trade-off:** Another good move is refused too, because it is not this line. The text says "not the next move of this line", not "wrong". It changes no XP, rating or schedule.

## D-381: Pieces move in the review and stay in the game on the analysis board

**Chose:** In the walk through a game you can move pieces. The game's next move goes on in the game. The engine's choice starts its line. Any other move gets an answer from the engine (the panel of D-181). On the analysis board, the game's next move now goes on in the game instead of starting your own line.
**Why:** A board that ignores your pieces feels broken, and the arrow keys are not for everyone.
**Considered:** Saving side lines in the move list, as Lichess does. That is a bigger change, and the analysis board is already there for free tries.

## D-373: The Deep scan button sits at the top of every review view

**Chose:** One row under the title of the review's panel: start, progress, and the switch between both scans. It is there on the summary, while you walk through the game and while you learn from your mistakes. The list of changed verdicts stays on the summary.
**Why:** Haseeb couldn't find the button. It was under the story and two large buttons on the summary only, so on a laptop you had to scroll inside the panel. In the other two views it didn't exist, and links from the Mistakes page open one of those.
**Considered:** A button in the row with "Flip" (no room next to "← Summary", and no place for the progress). A button on the Games page too (a scan makes sense when you doubt a verdict, and you see verdicts in the review).
**Trade-off:** The panel loses one row of height.

## D-374: Long games can be deep scanned from the Games list

**Chose:** A "Deep scan" link next to "Review" and "Analysis", with the progress and a stop button in the row, and "See deep scan" when it is done. Long means rapid, daily, or 40 moves and more. If the game was never reviewed, its normal review scan runs first, because the review compares the two. The database gets an index on `deep.depth` (version 9), so the list can ask which games have a deep scan without reading the scans.
**Why:** Haseeb asked for it on long games in the Games section. He didn't say if long means time or moves, so both count. This replaces the "Considered" line about the Games page in D-373.
**Considered:** The link on every game (more to look at in each row, and short fast games gain the least). A queue of several games (each scan already uses all engines, so it wouldn't be faster).
**Trade-off:** A short blitz or bullet game still needs its review opened first.

## D-390: "Are you improving?" is answered from the rating

**Chose:** The Progress page and the home page read the answer from the rating in the imported games, one time control and one account at a time. The change is put next to the swing that a player of unchanged strength shows over as many games: a random walk that is pulled back to the real strength (`usualSwing` in `rating-trend.ts`). Beyond two usual swings it says yes or no, from one on "probably", and below that "you are holding your level". The text says what happened first, then what luck can do, and always adds the change over all games.
**Why:** Accuracy says too little. In rapid, 100 rating points are worth 0.48 points of accuracy, and one game swings by 5.2. So 20 games against 20 only notice a jump of about 680 rating points. A rating counts every game, also without an analysis, and the opponents' strength is already in it. We checked the swing on real Lichess games: over 20 games it is 0.99 times the formula (progress-review.md).
**Details:** The size of a step is read from the player's own games, because a new account moves faster than an old one. The first games of a new account are left out until its steps are normal. After a jump that one game can't make, games are missing, so the full swing counts. An unrated game is left out: the import doesn't save that it was unrated, but the rating didn't move when it should have.
**Considered:** Asking Chess.com's stats page for the rating (one more request, and it has no history). Only drawing the chart, as other sites do (then a lucky week looks like progress). A straight line through the ratings (it takes a random walk for a trend).
**Trade-off:** "Holding your level" will be the usual answer: 59% of 5,146 real rating histories get it for the last 100 games. Over 100 games, a real gain of 50 points can't be told from luck.

## D-391: What changed in your play, part by part

**Chose:** Below the rating: accuracy and blunders with their charts, then a table with the opening, middlegame, endgame, errors, errors with little time left, chances taken and winning positions, then the tactics. Always the last games against the same number before them. The time control and the number of games (20, 50, 100, 200 or all) are in the address, so they stay when you switch the view or go back. A change is called better or worse only beyond 3 standard errors, measured between games. Only then it gets a color. This replaces the card "Are old weaknesses coming back?" (D-067), the bar of D-042 and the ranges of D-110, and it keeps the rule of D-049: first say what happened, then if luck can do it.
**Why:** The old page said that something changed, but not what. Its red and green text said "could be normal variation" right behind the color. And with about ten things compared at once, a low bar finds something every time. We put the games of two real players in random order, where nothing can have changed. With 2.5 standard errors, 12 to 15 of 100 views still said "clearly". With 3 it is 3 to 5.
**Considered:** The bar of the Tutor, 2.5 (it compares you with your opponents in the same games, not two times of your life, and too many false alarms here). A correction for the number of rows (hard to explain, and the rows depend on each other). Keeping the table of spots that came back (Deja vu shows those with a board).
**Trade-off:** Small real changes stay "can be luck" for long. That is why the rating comes first.

## D-392: Practice shows what it brought

**Chose:** A bar on the Practice view: how many of your own mistakes are learned, in training, or not tried yet. The card "Does practice show in your games?" (D-253) moved there from Trends. Achievements come last.
**Why:** Level, XP and streak say how much you did. They don't say if it helped.
**Considered:** A chart of learned mistakes over time (an attempt knows its day, but nothing says when a puzzle became "learned", so old data would be a guess). Showing how often puzzles were solved (it drops when harder ones come, and that looks like getting worse).

## D-400: "Import newest games" adds every time control

**Chose:** The button takes bullet, blitz, rapid and daily games, whatever was imported before. A time control that is new here starts at the last import, like the others. In the import form all four are ticked at first. This replaces a part of D-087 and D-196.
**Why:** Haseeb's newest games came in as rapid only. The first form ticked only rapid, later blitz and rapid, and the button silently kept to that choice. "Newest games" should mean all of them.
**Considered:** Also fetching all older games of a new time control. That can be thousands of games from a button that promises the newest ones, and opening the app can press it by itself (D-346). "Import all games" does it, and the Import page says so.
**Trade-off:** A player who wants only rapid must import with the form. The statistics are split by time control anyway.

## D-410: No advice that costs you "0.0 points"

**Chose:** The home page recommends something only when it costs at least 0.05 points every 20 games (`MIN_COST` in `packages/core/src/insights.ts`). Below that the number is shown as "0.0". Then the page goes on to the daily training and says that nothing stands out. The list of weak spots on the Mistakes page keeps a weakness that is clear but cheap, and says "It costs you hardly any points."
**Why:** Two small slips in the same position are a repeated mistake. Spread over 200 games they cost about 0.02 points every 20 games. The page still put them first, because `pickPriority` took the biggest cost, however small. With one of our two real test players this happens as soon as the bigger mistake is drilled.
**Considered:** Showing two decimals ("0.02 points" is still no reason to train it). A higher bar, like 0.1 (with 200 games, real repeated mistakes cost 0.05 to 0.15, so most advice would go).
**Trade-off:** Such a mistake is not lost. It stays in the Deja vu list and in the puzzles.

## D-420: Draw arrows with the right mouse button, as on Chess.com

**Chose:** On every board, holding the right button and dragging draws an arrow, and a right-click alone circles a square. Shift makes it green, Ctrl red and Alt purple; without a key it is yellow. Drawing the same arrow again takes it back, and a left-click clears everything. Drawings stay until the position on the board changes. Shift with the left button works too, for a laptop without a good right button. chessground has all of this built in. We turned it on and changed the colors.
**Why:** Haseeb asked for the arrows of Chess.com. These are its buttons and keys, taken from its help page, so nobody has to learn new ones. Two things differ. Alt is blue there, and this app has no blue. And a right-click there fills the square, in red without a key, while chessground draws a circle in the color of the arrows.
**Details:** An arrow ends where the button is released. chessground would move it to the nearest square a queen or knight can reach, which is wrong for a plan like "king to h5". The board on the home page can't be drawn on, because it is a link.
**Considered:** Bent arrows for knight moves, as Chess.com draws them. chessground only draws straight ones, the app's own arrows are straight as well, and players have asked Chess.com for straight ones since 2020. Drawing on a phone: Chess.com doesn't have it either, and it needs a button that switches between moving and drawing. Keeping the arrows of every move while you step through a game, which needs a place to save them.
**Trade-off:** The app's own arrows are green, red and yellow too, so in the review you have to remember which ones are yours. Purple is never the app's.

## D-430: A reviewed game counts as analyzed

**Chose:** When a game review is done and the game has no analysis yet, the review's normal scan is saved as its analysis too. The game gets its accuracy in the Games list, its mistakes and its puzzles, and it no longer waits for "Analyze". Games reviewed before this change are counted once, when the app opens. This replaces a part of D-052, where the review was only a cache.
**Why:** Haseeb reviewed a game and the Games list still said "Not analyzed yet". The review had scanned every position to the same depth, 14, so scanning it again brings nothing. It looks at the best two moves instead of one, and the accuracy formula uses only the best one, so the number can be compared.
**Details:** A game that has an analysis keeps it, so opening a review never changes your puzzles. A deep scan still changes nothing (D-372). Started from the Games list, it makes the normal scan first, and that one counts. The suggested batch stays at 10 games until 10 are analyzed. Before, one reviewed game would have made the first batch 50.
**Considered:** Showing only the accuracy in the list (then the list says "analyzed", but the mistakes and puzzles are missing). Using a saved analysis to open the review faster (it has no second-best move, which brilliant and great moves need).
**Trade-off:** In a game analyzed before its review, the two numbers can differ a little, because they come from two runs of the engine.

## D-440: A puzzle on the board counts once

**Chose:** Each puzzle that comes on the board gets a number, its turn (`turn` in `PuzzlesPage.tsx`). A result is saved only if this turn has none yet. An answer of the engine that belongs to an older turn is thrown away. If saving fails, the answer still shows, with "This try couldn't be saved, so it doesn't count."
**Why:** A double click on "Show the answer" saved two tries. Changing the order while the opponent was answering put the old position on the new puzzle. Both come from work that ends later than the page expects.
**Considered:** Disabling the buttons while something runs (React draws the disabled button a moment too late for a double click, and it doesn't help with the engine). A check in the database (the same puzzle may be solved twice on one day, so two tries look right there).

## D-441: A weakness is compared within one time control

**Chose:** `weaknessTrend` compares the newer half of your games with the older half in one time control only: the one with the most games on both sides. The text names it, like "in your rapid games". This changes a part of D-253.
**Why:** Players make more mistakes in fast games. We simulated a player who never changes, from 135 real games in each time control, 40 games against 40. Rapid first and bullet after was called "worse" in 27% of the tries. Rapid against rapid: 0.3%. Since D-400 the import brings every time control, so this mix is common.
**Considered:** Correcting the numbers for each time control (it needs the usual error rate of every time control at every level). A higher bar (it hides real changes too).
**Trade-off:** If you play many time controls a little, there may be no answer yet.

## D-442: One big engine job at a time, and no reload while it runs

**Chose:** "Analyze" waits until a running deep scan is done, and the page says so. A new version of the site waits for the analysis, a deep scan and an import before it reloads. An account can't be removed while a deep scan runs.
**Why:** Together they ran 6 engines on 4 cores. And the reload only knew about the normal analysis, so a deep scan of a minute or two was lost.
**Considered:** Stopping the deep scan when "Analyze" starts (the work so far is lost). Saving a half-done scan (more code for a rare case).
**Trade-off:** An open review still starts at once, also during an analysis, because you are looking at it and waiting.

## D-443: Filters on the Games page, and cards on a phone

**Chose:** Filters for time control, result, analyzed or not, and opponent. They are in the address, so back and reload keep them. "Analyze" takes its games from the filtered list. On a phone each game is a small card. The box with the number of games can be empty while you type.
**Why:** Chess.com filters its game list and we didn't. With all time controls imported (D-400) you could not analyze only rapid. On a phone the "Review" link was off the screen.
**Considered:** A date filter (the list is already newest first). A table that scrolls sideways on the phone (you have to know that there is more).
**Details:** Typing an opponent's name replaces the address instead of adding to the history, so "back" doesn't step through the letters.

## D-450: Google proves who owns an email, an old password doesn't

**Chose:** When someone signs in with Google for the first time and an account with that email exists, Google is linked, the old password is removed and all logins of the account end. The page says so, and the owner can set a new password. This changes a part of D-036.
**Why:** Sign-up does not check that an email is yours. So an account with a password only shows that someone typed that email. Google has checked it.
**Considered:** Confirming the email at sign-up (needs an email service, comes with password reset). Refusing to link (the real owner could never use their own email).
**Trade-off:** Someone who really chose that password has to set it again once.

## D-451: Limits that count the account, not only the address

**Chose:** After 10 wrong passwords for one account within 15 minutes, it takes no more guesses until the time is over. That also counts for the "current password" when changing it, and for emails without an account. An IPv6 visitor counts by their network (/64). Sign-up allows 30 accounts an hour from one address. New passwords must not be a very common one, one or two characters repeated, or the email itself.
**Why:** A limit per IP address does nothing against someone with many addresses.
**Considered:** A captcha (one more service, and it annoys players). Asking haveibeenpwned.com about each password (another service that must be up). A list of common ones is enough together with the limit.
**Trade-off:** Someone can lock an account's password login for 15 minutes on purpose. Open logins and Google still work then.

## D-452: The browser only runs our own code

**Chose:** A Content-Security-Policy in `apps/web/public/_headers`. Scripts only from our site, plus the one inside `index.html`, named by its hash. Data only goes to our API, Chess.com, Lichess and Sentry. No other site can show the app in a frame. The API's answers get strict headers of their own. A link to a game must start with `https://`, in uploads and in backup files.
**Why:** React already escapes text. This is the second wall, for the day something slips through.
**Considered:** `style-src` without `'unsafe-inline'` (the static pages have styles inside, and styles can't run code).
**Trade-off:** A new outside service must be added to the policy, or the browser blocks it. `vite preview` sends the same headers, so the browser tests notice.

## D-453: No account can fill the database, and safer building

**Chose:** One user can store 50 Chess.com accounts, 50,000 games, 100,000 mistakes and 200,000 tries. The API's log leaves out the query of an address, because Google's login code comes in one. In GitHub Actions the key can only read, and actions are pinned to an exact commit. An old esbuild with a known hole is replaced.
**Why:** The free database has 500 MB for everyone. And a tag like `v7` of an action can be moved to other code.
**Considered:** Limits per day (harder to explain, and a first upload is large).
**Trade-off:** Pinned actions don't update by themselves.

## D-460: No endgame tables

**Chose:** The app doesn't ask Lichess's endgame tables. The engine stays the only judge.
**Why:** We measured it first, on 2,400 games. The tables would change a verdict in 1 of 200 games, and the engine's best move was never wrong in 875 endgame positions. The numbers are in accuracy-check.md.
**Considered:** Correcting every position with 7 pieces or fewer after the scan. Lichess stops answering after about 100 questions and wants a minute of silence, so a long analysis would need a queue, a second try later, and a rule for when you are offline.
**Trade-off:** Up to 1 in 4 real mistakes in these rare endings is missed. They are close calls for the engine, with a score under 2.5 pawns.

## D-470: A puzzle is built when it comes up

**Chose:** The queue only holds what sorting needs: which puzzle, which game, how serious, tried before or not. The puzzle itself is built when it comes on the board. The numbers beside the themes and the sessions are counted in the worker for big sums. Which mistakes sit in repeated positions is worked out there too, after the home page's advice, and the queue uses the last answer.
**Why:** The page read every game and built up to 300 puzzles before it showed one. With 833 games it took 2.8 seconds from the home page until you could move, and about 9 on a processor four times slower. Now it is 0.6 and 0.9, together with D-481. Half a second of that is the opponent's move being played.
**Considered:** A nicer loading picture (the wait stays). Saving built puzzles in the database (a second copy that has to follow every new analysis).
**Trade-off:** After new games, the "Deja vu" badge can be one visit behind.

## D-471: The home page is complete at once, and its advice stays still

**Chose:** The page shows the best thing it knows with a board and a button in the first moment: the advice of the last visit, or else the next puzzle. The new advice is worked out meanwhile. In the first 4 seconds it takes the place of the old one. After that a different headline waits behind the link "New since you opened this page". Solving puzzles and importing games keep the saved advice usable, and each Chess.com account has its own.
**Why:** The page said "Finding what to work on" beside an empty half until the advice was ready: 1.7 seconds in our test, and up to 2.5. On a slow computer a puzzle came next, and then another headline. The button could change just before you clicked it. Now the page is complete after 0.2 seconds.
**Considered:** Never changing the headline during a visit (after an import you would read old advice for a whole visit). Changing it whenever the answer is there (that was the problem).
**Trade-off:** The first advice after the very first import still takes some seconds.

## D-472: The menu stays where it is, and on a phone it is at the bottom

**Chose:** The five groups and the pages of a group are always visible and never move. From 60rem (960 px) on they are one row. On a phone the groups are a bar at the bottom of the screen, and the pages of the group a row at the top. All of them are real links. The group "Insights" is now called "Stats", because one of its pages has a view called Insights. The number at Training counts the reviews that are due, not every puzzle there is.
**Why:** The links moved when you changed the page, because the open group grew. On a phone and on a small laptop window everything was behind a "Menu" button. A usability study by the Nielsen Norman Group found that hidden menus are used less and make tasks slower.
**Details:** This replaces the menu of D-047.
**Considered:** All eight pages in one row (too many for a phone, and the groups follow the order of the work, D-279). Icons without words (you would have to guess).
**Trade-off:** The bar takes 57 px of a phone's screen.

## D-473: Back brings a page back as you left it

**Chose:** Every step in the browser's history gets a name. Under that name `visits.ts` remembers how far you had scrolled and what was open. Back, forward and a reload bring that back. A new page starts at its top.
**Why:** You opened game 40 of the list, came back, and stood at the top of the list again. The browser normally does this by itself, but here the page is drawn after the address changes and is short until its data is read.
**Considered:** Keeping the old page in memory, hidden (memory, and its queries keep running). A router library (still needs code for the opened rows).
**Trade-off:** A page that needs more than 5 seconds to grow stays where it is.

## D-474: One place for the answer and one for the buttons

**Chose:** Every page with a board now has the same two fixed places. One status (a square, a title, one line) says what to do and how it went. The buttons stay at the foot of the panel, or right under the board on a phone. A wrong move stays on the board for 0.7 seconds with a red cross, and then the piece goes back. The step buttons are drawn in the page.
**Why:** The buttons moved up and down with the text above them, and on a phone they were below the screen. A wrong move jumped back at once, so you missed that it was wrong. And some systems showed the signs on the step buttons as blue pictures.
**Considered:** A message over the board (hides the pieces you are thinking about). Leaving the wrong move on the board until a click, like some apps (one more click for each try).
**Details:** The parts are in `puzzles/puzzle-parts.tsx`, the places in `board/BoardStage.tsx`. A press on the board ends the 0.7 seconds, so a fast player doesn't wait.
**Trade-off:** The status keeps room for its text, also when it has little to say.

## D-475: The games list comes first

**Chose:** The Games page starts with one line about how many games there are, one small box for the analysis and one row of filters. Then comes the list. The number tiles are gone, they are on the home page. A click anywhere on a row opens the game. After an analysis the button leads to the puzzles it found.
**Why:** On a laptop you saw one game without scrolling, on a phone none. Now it is seven and two.
**Considered:** Hiding the filters behind a button (you don't find what you don't see).
**Trade-off:** The box for the analysis says less. How the depth works is in Settings.

## D-476: Mistakes: the kinds are buttons, long explanations open on a click

**Chose:** Blunders, mistakes and missed wins are three buttons with their numbers. The weak spots are one line with the most important ones, and the table opens on a click. A phone shows a list in place of the table. On the clock report and Insights, "How to read this" is folded away too.
**Why:** The weak spots filled the first screen before the first mistake, and on a phone the table was cut off at the side.
**Considered:** A page of its own for weak spots (one more place to look, for the same data).
**Trade-off:** Someone who never opens the line doesn't see the table. The home page still names the most important weak spot.

## D-477: Deja vu is worked out in the worker

**Chose:** The Deja vu page asks the worker for the repeated positions. The home page's advice needs the same data, so after it the worker has them ready. The page's question goes in front of the other sums.
**Why:** With 833 games the page needed 1 second from Home and froze for almost half of it. Now it is 0.2 and 0.15, together with D-481.
**Considered:** Saving the result in the database (large, and out of date after each game).
**Trade-off:** If you open Deja vu directly, before the home page, it still takes about 1.1 seconds, because the worker has to start. The page is frozen for 0.2 seconds of that, before it was 0.5.

## D-478: One way to say that there is nothing yet

**Chose:** One component, `NothingYet`. It says what will be on this page and has the one button that brings it: import games, or analyze the newest ones right away. When all puzzles are solved, the page says so, and when the next one comes back.
**Why:** Eight pages said it in eight ways, and some had no way on. A player who had solved everything read "No puzzles due right now", without a date.
**Considered:** Showing example data on empty pages (you can't tell it from your own).

## D-479: Import asks for a name, nothing else

**Chose:** The import form is a name and a button. Time controls and dates are behind "Only some time controls or dates". A long import shows how far it is.
**Why:** Most players want all their games, and that is the default. Between the name and the button stood a tick box and six more fields, greyed out until you removed the tick.
**Considered:** Leaving the choices out (you may want only blitz from this year).

## D-480: Every failed sync tries again

**Chose:** The next try is planned where a sync fails (`retryLater` in `sync.ts`), whoever started it. When a restore breaks off, its message stays until the restore goes on, and the count goes on from there. The page no longer says "Everything is synced" beside an error.
**Why:** After "Sync now" failed, the page said that it would try again, but only the automatic sync did that. And a second try that failed at once replaced "Your progress is 51% restored" by a general message. A browser test found this on a slow run.
**Trade-off:** None that we know of. The waiting times are the same as before: 30 seconds, then twice as long each time, up to 10 minutes.

## D-481: A page is drawn the moment its file is there

**Chose:** Each page keeps a file of its own. `loadable`, a small loader of our own, draws a page as soon as its file is there. One second after the start `loadAhead` gets the files of all other pages, one after the other, when the browser has nothing to do.
**Why:** On its first visit every page said "Loading..." for 0.3 seconds, although its file was there after 10 ms. That is how React works: once `lazy` and `Suspense` have shown their "Loading...", React keeps it for at least 300 ms so that a page doesn't flicker. Now the first visit takes 5 to 30 ms, like every other.
**Considered:** One file for the whole app (then the first screen waits for the board and all reports, D-068). Loading a page when the mouse is over its link (a phone has no mouse). `startTransition`, which keeps the old page until the new one is ready (our router reads the address with `useSyncExternalStore`, and React always draws such a change right away).
**Details:** After an update of the site an open tab has all its pages already, so it rarely needs the reload of D-195. A file that can't be loaded ahead changes nothing. It is asked for again when you open that page, and only then the page reloads.
**Trade-off:** Every start reads 270 kB of code that a visit may not need. It is downloaded anyway, for use without internet (D-280). On a processor four times slower this never kept the page busy for more than 0.05 seconds at a time.

## D-490: Four pages for people who come from a search engine

**Chose:** Four plain HTML pages in `apps/web/public`: puzzles from your own games, analyzing Chess.com games, repeated mistakes, and what a blunder, a mistake and a missed win are. Each has its own title, description and address, and a picture from the real app. They link to each other, and the first screen of a new visitor links to them. The privacy page has the same look now.
**Why:** Google ignores everything after the `#` in an address. All pages of the app live there (`#/puzzles`), so for a search engine the whole site was the home page and the privacy page. Nobody who searched for "chess puzzles from my own games" could find it.
**Considered:** Real addresses instead of `#` for the whole app (D-033). That changes every link and bookmark, and the pages would still be empty for a search engine, because they show the player's own games. A static site generator (a new tool for four pages). Many small pages, one per keyword (Google treats those as spam, and nobody wants to read them).
**Trade-off:** The head and the foot are repeated in five files. `test/seo.test.ts` checks that they fit together. `pnpm dev` doesn't find these pages under their short address, only `pnpm preview` and the live site do.

## D-491: The home page has text without JavaScript

**Chose:** A `<noscript>` block in `index.html` with a heading, one paragraph and links to all pages.
**Why:** The HTML of the home page was an empty `<div>`. Google runs JavaScript, but later than it reads the HTML. Many other crawlers never run it.
**Considered:** Putting the text in `#root` until React starts. A returning player would see the text for new visitors flash up on every visit, and the script that notices a failed start (D-202) looks at whether `#root` is empty.

## D-492: Titles, sitemap and app information

**Chose:** The home page's title says "chess puzzles from your own Chess.com games". The sitemap and all links use `/privacy`. A JSON-LD block names the site and describes it as a free web app.
**Why:** The old title didn't have the words that people search for. `/privacy.html` in the sitemap was a redirect to `/privacy`, because Cloudflare Pages removes `.html`. With the JSON-LD, Google can show "Movetrace" as the site's name in place of the address.
**Considered:** Star ratings in the JSON-LD (we have no ratings, and invented ones break Google's rules). A keywords tag (Google ignores it). An `llms.txt` file (no search engine has said that it uses it).

## D-493: Google Search Console, with a tag in the page

**Chose:** The site is registered in Haseeb's Google Search Console. A meta tag in `index.html` proves that it is ours.
**Why:** Search Console tells Google about the sitemap, and shows which pages Google knows and what people searched for.
**Considered:** Google's HTML file (Cloudflare Pages redirects addresses that end in `.html`). A DNS record (we can't add one to `pages.dev`).
**Trade-off:** Without the tag Google stops showing us the data, so it has to stay.

## D-500: A trade is not a hanging piece

**Chose:** A move gets the label "Hanging piece" only when the opponent wins 2 pawns or more after what the move itself took is subtracted (`isHangingPiece` in `motifs.ts`).
**Why:** A rook that takes a rook and is taken back was called a hanging piece. In 439 mistakes of two strong public players, 23 of the 74 "hanging piece" labels were such even trades. They filled the list with false examples and pushed "Stop leaving pieces hanging" up as a weak spot.
**Considered:** Subtracting the capture for every tactic. That took away a real fork, where a knight took a rook and lost the queen to a fork a move later. So only this one label looks at the trade.
**Trade-off:** Saved mistakes had to be corrected too. Version 10 of the browser's database does it once, without the engine. The tactics that compare you with your opponents (`gameKeys.tactics`) are worked out again when they are needed, because they carry the number of their rules.

## D-501: A sacrifice is explained by what follows it

**Chose:** When the opponent's answer first gives something up, the explanation says so and goes on until the point where it pays off: "It gives up a bishop: after Kxf7 comes Ng5+. Then Qxg4 takes your bishop." Deja vu reads the engine's saved line, so it can say the same.
**Why:** The text was "The best answer is Bxf7+, taking your pawn on f7." The bishop can be taken on f7, so the reader learned nothing about why the move was wrong.
**Considered:** Showing only the line of moves. It is there already, but the reader has to find the idea alone.
**Trade-off:** A queen that takes a queen and is taken back is no sacrifice, so take-backs on the same square are left out. A sacrifice whose point comes after the end of the saved line keeps the short text.

## D-502: "Missed free piece"

**Chose:** A tenth tactic label: the best move simply took a piece and kept it, and the player played something else. The engine's line must keep at least 2 pawns, a piece that is only taken back doesn't count, and the played move must not have won as much.
**Why:** 324 of 439 mistakes had no tactic at all. The app named the pieces you leave hanging, but not the ones your opponent leaves and you don't see. 17 of the 439 are such misses.
**Considered:** Putting them under "Hanging piece". That is the opposite mistake: one is a careless move, the other is not looking at what the opponent left. Labels for pawns (too many, and a pawn is seldom the reason).
**Details:** To know if a piece was only taken back, we need the opponent's move before. The upgrade reads it from the saved game, and only for the few mistakes where it matters. The practice puzzles have no new theme, because Lichess's "hanging piece" puzzles are exactly about taking a free piece.
**Trade-off:** The server needs one more row in `tags` (migration 0011).

## Measured on Dec 25 and not built

- **Analyzing a game from the last move to the first**, so that the engine remembers what comes later. On 16 games it found the same mistakes and was not clearly faster.
- **Keeping the engine's answer for openings you play often.** It would save about one position in ten.
- **Dropping puzzles where most moves are right.** In 7 of 110 puzzles at least half of all legal moves pass. Too few to add a rule for.

## D-510: The Games page adds up the games it shows

**Chose:** Four numbers above the list that follow the filters: score, your accuracy next to your opponents', blunders per game, and wins that slipped. Each game shows your color, the opponent's rating, both accuracies and your mistakes. "Was winning" opens the move where the win got away (`slippedWin`, changed in D-525). New filters: your color, and "Winning, not won".
**Why:** The page had a small bar and one average that nothing stood next to. The mistakes of each game were worked out but not shown. Wins that slipped are the games most worth another look, and there was no list of them.
**Considered:** Charts and trends (the Progress page has them). Sorting by column (more to learn, and the filters find the same games). The rating change of each game (Chess.com gives only the rating after it, and with missing games the difference is wrong).
**Details:** A number that the filter itself decides is left out: lost games always score 0%. `listStats` serves the home page too, so the two can't disagree. The column "Moves" was gone for an hour to make room. Haseeb wanted it back, so it is there again and the columns stand a little closer.
**Trade-off:** "Winning" means a win chance of 80% at some point, also when the player never noticed it. That is the rule of "Converted" on the home page.

## D-520: Moves you repeat are checked in every game, without analyzing the games

**Chose:** After an import the engine searches only the positions that two or more games share, and the position after each move played there. It uses the same depth as the analysis. The answers go into a new table, `positionEvals` (version 11 of the browser's database). Deja vu, the opening mistakes and the advice on the home page use them for games that aren't analyzed.
**Why:** Deja vu gets better with every game, but an analysis takes hours. 874 games have 64,286 positions, about two hours of work on Haseeb's laptop. Only 1,346 of them come up in more than one game, and those took 154 seconds with one engine. We tried it with the games of two public players, 210 and 110 of them analyzed. The mistakes made in two or more games went from 2 to 12 and from 4 to 14. The verdict on a move was the same as in the full analysis for 99.9% of 2,169 moves.
**Considered:** Analyzing more games by itself (hours, and a hot laptop). Lichess's free evaluations (openings only, and the player's positions would go to another site). Saving the answers as analyses (a game would look analyzed and have no mistakes).
**Details:** 40 positions at a time are saved, so stopping loses little. An analysis or a puzzle that runs at the same moment gets the engines first. A Web Lock keeps two tabs from doing the same work. The table is a cache: it is not in backups, and removing an account empties it. Since D-631 it goes to your other devices.
**Trade-off:** Two things still need the whole analysis: mistakes in nearly the same position, and what a pawn structure costs. The page says so.

## D-521: Only games where the mistake was possible count

**Chose:** An entry for nearly the same position (D-230) leaves out the games where the usual move would have been fine. "Went wrong in 4 of 6 games" stands where "4 of 203" would have been.
**Why:** With all games checked, some entries counted hundreds of games that came close. In 195 of those 203 games the move was not wrong, or nobody had checked it. The number said "you nearly always get this right", but those games had never asked the question.
**Considered:** Showing both numbers. The second one doesn't help to fix anything.
**Details:** This replaces the "neutral" games of D-241. Positions where the engine has not answered yet wait in `Spot.untested` and count from the moment it says that the move goes wrong there.

## D-522: A mistake made twice is always on the list

**Chose:** The list shows positions from three games, and also from two when the player went wrong both times.
**Why:** Two out of two is the clearest case of a repeated mistake. For one public player the page hid the second most expensive one (0.9 points), while the home page could recommend it.
**Considered:** Two games for everything. That adds many positions that went wrong once in two games, which is not a habit.

## D-523: The opening mistakes are Deja vu's, and each has a drill

**Chose:** "Mistakes you repeat in the opening" lists the same entries as Deja vu, with the same points and the same drill. It adds one kind that Deja vu leaves out: a move that loses at least 5 points of win chance on average, every time you play it. What is fixed is no longer listed.
**Why:** The page had its own rules (`openingLeaks`, D-100). It showed one mistake twice when the position differed by one pawn, and it listed mistakes that were already fixed. Only the ones from 20 points on had a "Practice it" button. Now one rule serves both pages.
**Considered:** Listing the small losses in Deja vu too. For one public player that adds 30 entries, most of them worth 0.1 points. In the opening they are worth a look, because you decide about the same position in every game: 6 points in 11 games cost as much as two blunders.
**Details:** `habitSpot` marks every game with the usual move as wrong, so all texts and the drill work without a special case. The drill refuses the usual move, also when it loses less than the 10 points that a drill normally allows. The sums run in the worker, once for all games and once for each time control.

## D-524: The analysis looks quickly first, and closely where it matters

**Chose:** Each position of a game gets a quick search to depth 11. Where a move changes the win chance by 5 points or more, the positions before and after it are searched again to depth 14. Positions with at most two pieces next to the kings and pawns get depth 14 at once. The rule is one function in core, `scanGame`. The app uses it, and so do the two scripts that check the app.
**Why:** The analysis is the longest wait in the app. Most moves change nothing. Every mistake, puzzle and label comes from the two positions around a move, and those still get depth 14. In a browser, 20 games of two public players took 43 seconds instead of 60. The new scan found the same 36 mistakes, and 4 more that were close to the limit of 20 points. With 93 other games, outside the browser, it took 40% less time.
**Checked:** On those 93 games, 104 mistakes are the same in both scans. The old scan has 11 that the new one doesn't, the new one has 12 of its own. We searched them to depth 24: 7 of the 11 are real, and 11 of the 12. The old scan doesn't agree with itself either: run twice, 5 of 30 mistakes changed. The average accuracy of a game stays the same (0.1 points more, give or take 0.4).
**Considered:** Only the quick search (it misses real mistakes, and D-370 already says no to that). Depth 10 for the first look (5% faster, but it loses more of the small slips). Searching backward or keeping the answers for known openings (measured on Dec 25, little gain).
**Details:** After each round the function asks again, because a new score can move the change to the next move. Games that are already analyzed stay as they are. The game review still searches every position to depth 14 with two lines.
**Trade-off:** In quiet positions the saved score is rougher. Of the small slips (10 to 20 points) the new scan finds about 5% fewer. The Lichess averages in the Tutor were made with the old scan. The new one gives a move about 0.2 points more accuracy, and two rating levels are 0.85 points apart.

## D-525: "Win it back": play on where a won game got away

**Chose:** A new exercise, `#/win`. It takes a game that you were winning and didn't win, and puts you back on the board shortly before the win slipped. Stockfish defends. Stay winning for 10 moves, or give mate, and the game is won back. A move that lets the win slip goes back at once, and the round goes on. The home page offers one such game a day, before its usual advice.
**Why:** Of everything we measured, this costs the most. In the games of two public players, 74 of 399 and 25 of 55 winning games were not won. That is 2.4 and 4.0 points for every 20 games. The best advice on the home page was worth 0.06 and 0.13. The app had puzzles from missed wins, but a puzzle asks for one good move. A won game asks for good moves until it is over.
**Checked:** We searched all 99 starting positions again to depth 16. 98 are winning. For the last one the page says "This one was not won after all" and takes it off the list. In 97 games a move of the player gave the win away, and it cost about 35 points. The two others were resigned or drawn in a winning position.
**Considered:** Ending the round at the first slip. In their real games, the two players stayed above 70% for 10 moves in only 40% and 31% of the cases, so most rounds would end in failure. Playing until mate (often 40 moves). A weaker opponent (then you can win with bad moves). Counting 80% as the limit, as for "winning" (a step from 81% to 78% is not a mistake).
**Details:** `slippedWin` names the move that cost the win. The old rule named the step over the 80% line, and in 18 of the 99 games that was only a small step before the real mistake. The Games page uses the new rule too. The exercise starts up to three moves early, so the position itself doesn't tell you which move matters. For the move from the game, the worse of two scores counts (D-083). A round with a slip or a hint is saved, but the game comes back when no untouched one is left.
**Trade-off:** These two players are not worse at it than others. In even games they let 29% and 38% of their winning positions slip, and their opponents 26% and 36%. It is simply where the most points are. Whether the exercise helps will show in "Converted" on the home page. The results are in this browser and in backups, not in the account sync.

## D-526: New puzzles come from recent games first

**Chose:** A new puzzle weighs what the mistake cost, and half of that for every 100 games the player has played since (`freshness` in core). The daily puzzles, every practice set, the first puzzle on the home page and the one that starts a focus session all use it.
**Why:** The daily puzzles should show how you play now. For a player with 521 analyzed games, the first five puzzles came from a median of 260 games ago, and one in ten came from the last 50. Some of those mistakes are long gone. Now the median is 74 games ago, and one in three comes from the last 50. The mistakes are about as serious as before (36 points instead of 38). The puzzle on the home page was always the most expensive one of all time. Now it is an expensive one from the last few games.
**Considered:** Only the last 100 games (a serious mistake from game 101 would never come). Counting days instead of games (after a break everything would look old, although nothing has changed). Half after 200 games (the change was too small to notice).
**Details:** A position is as fresh as the last game in which it went wrong, so a mistake you still repeat never looks old. Reviews keep their schedule. "Worst first" still means the worst ones. The dates come from an index, so no game is read for it. Weights can now be far below 1, so the sampling uses logarithms.
**Trade-off:** Old mistakes come up rarely while there are new ones. They are still there with a filter, and on the Mistakes page.

## D-527: Ask once whether new games should come by themselves

**Chose:** After an import by hand that brings new games, Home, Games and Import ask one question: "Should Movetrace get and analyze your new games by itself when you open it?" Yes sets the setting from D-346 to "Get my new games and analyze them" and analyzes the games that just came in. No is saved as well, and the question never comes back. Three things about the setting changed too: coming back to a tab after an hour counts as opening the app, an analysis that a closed tab cut off goes on at the next opening, and one opening analyzes at most the newest 50 games.
**Why:** Everything in this app starts with your new games, and the switch for getting them by itself was off and deep in Settings. You had to press two buttons after every evening of chess. The moment you press one of them is the best moment to ask.
**Why these three changes:** Phones and many people keep a tab open for days. Such a page never loads again, so "when I open Movetrace" never happened for them. An analysis stops when you close the tab, and before, nobody went on with it. And after a long break, or a first import of 2,000 games, "analyze them" would have kept the computer busy for hours.
**Considered:** Switching it on for everyone (it sends requests to Chess.com and keeps the computer busy, so the player should decide). Asking after the first import (the next step there is the first analysis, and one question at a time is enough). A box over the page (it stops you, and this can wait).
**Trade-off:** The answer is saved in this browser only, like the other choices on Settings that belong to a device. A phone asks again.

## D-528: An analysis doesn't take the headline

**Chose:** If the home page has something to train, that stays in the headline while games are analyzed. The header counts the games. New advice that comes out of the analysis waits behind the link "New since you opened this page" (D-471). "Analyzing your games" takes the headline only if there is nothing to train yet, and then it stays there until the analysis is done. The home page and the header also start over when you come back to a tab after an hour, because both are about today.
**Why:** Since D-527 an analysis can start at every opening. I opened the home page with four new games waiting and wrote down every change of the headline. "Win this game" with its button was there after 0.2 seconds. After 0.6 seconds the progress of the analysis took its place, for 8 seconds here and for longer on a slower computer. So the button went away just before you could press it.
**Why a tab starts over:** A live query runs again when data changes, and midnight changes no data. A tab from yesterday still said "5/5 today" and had no game to win back.
**Details:** The order is now a game to win back, the training priority, the next puzzle, and more analysis when none of these is there. Before, a player without a puzzle left was told to analyze, also when a game to win back was waiting.
**Considered:** Starting the analysis when you leave the home page (then the new games are ready later, and people who stay there never get them). A timer that draws the page again at midnight (nobody looks at it then).
**Trade-off:** After an hour away the home page loads again, which takes a fraction of a second, and it is at its top.

## D-529: One wrong move counts in one entry of Deja vu

**Chose:** Each position has one usual mistake: the wrong move that cost the most there. Positions belong to one entry when that mistake is the same move and Stockfish answers it the same way, or when the same better move was missed close by. Everything else that went wrong in those positions is part of the same entry. The title, the red arrow and the "Why not" all speak about the usual mistake.
**Why:** We imported all 4,881 of Haseeb's games and looked at the page. One move was wrong in 97 games. The page showed it many times, because every rare mistake in the same position had its own entry, and each of those counted the 97 again. The entry at the top was about a move played three times. In all, 696 wrong moves were counted 1,292 times too often.
**Checked:** With the new rule his page has 148 entries and counts no wrong move twice. We searched the 20 most expensive ones again to depth 18. In 18 the usual move loses 10 points of win chance or more, and in the other two it loses 9.
**Considered:** One entry for each position, without grouping (a mistake in nearly the same position would be split again, which D-230 solved). Showing the rare mistakes in their own entries and leaving the usual one out (the sum would be right, but the same board would come up five times).
**Details:** A move that went wrong twice comes before a single accident, even when the accident cost more. In the first moves all boards look alike. 1. e4 d5 and 1. e4 e5 differ in four squares. So two boards are close only when they share at least as many changes since the start as they differ in (`squaresApart`).

## D-530: The worker makes the lists of Deja vu

**Chose:** The worker for the big sums keeps the games and answers one question: which entries, for these filters? The page gets lists and no games. While the page is open, the worker is not stopped, so the next filter is quick.
**Why:** With 4,881 games the page stood still for 1.5 seconds when it opened, and again at every filter. It got all games from the worker (37 MB, copied) and then made the lists itself.
**Checked:** With the same games the longest stop is now 52 ms, and the page is there after 4.1 seconds instead of 5.4. A filter answers in 0.3 to 0.7 seconds. The answer is 4 MB.
**Considered:** Making the lists quicker on the page (a few passes over 390,000 positions stay a few passes). Sending only a part of the games (the filters need all of them).
**Details:** Sorting and "Show" need no worker, so they answer at once. While a new answer is on its way, the old list stays and gets paler after a quarter of a second. A job can now have an input (`JobInput` in `heavy-jobs.ts`).

## D-531: Opening an entry doesn't move the list

**Chose:** When you open another entry of Deja vu, only its content changes. The list keeps its place, and the filter box stays open until you close it.
**Why:** With 50 entries you scroll down, open number 15, and the list jumped back to the top. The reason was a `key` on the entry. In React another key means another component, so everything inside was built anew, and the list is inside. The filter box closed for the same reason as soon as a filter brought another entry to the top.
**Considered:** Saving the scroll position and setting it again (it works, but you see the jump).
**Details:** `SpotView` keeps which position and how many moves you look at, together with the entry they belong to. For another entry they start again.

## D-532: Only new analyses are read

**Chose:** Version 12 of the browser's database adds two indexes: when each game was analyzed, and which games have named tactics. The Games page, the home page, Insights and Tutor keep what they worked out for a game. They ask the index which analyses are new, and read only those.
**Why:** An analysis is the biggest thing in the database, about 20 KB. The Games page read all of them again after every analyzed game. With 2,000 analyzed games that stopped the page for 0.7 seconds each time, and the analysis itself got slower.
**Checked:** We analyzed 12 more games in a browser that already had 2,000. Before: 27.7 seconds, and the page stood still for 8.3 of them. Now: 22.2 seconds and 0.5. Insights went from 5.5 to 0.4 seconds in 8 games. The Games page opens in 0.3 seconds instead of 0.8 when you come back to it.
**Considered:** Saving the accuracy next to each game (one more thing that can go stale, and every rule change would have to rewrite it). Asking less often (the list would lag behind the analysis you are watching).
**Details:** Making the indexes happens once, at the first visit, and changes no data. The id of a mistake begins with its game, so counting the mistakes needs the index only. For more than 200 rows `eachOf` walks through the table in parts. One request for each row is slower then.

## D-533: Reports rest while games are analyzed

**Chose:** While an analysis runs, a report is made again only after ten times as long as it took to make. A new game never cancels a report that is on its way. When the analysis is over, every report is made once more.
**Why:** An analysis saves a game every few seconds, and every page asked for its numbers again each time. With 2,000 analyzed games the numbers took longer than the next game. With the home page open, 29 jobs were asked for while 10 games were analyzed, and 25 were still waiting at the end. Deja vu was worse: every new game cancelled the lists and started them again, so the page did not open at all.
**Checked:** The home page now asks for 4 jobs in the same 10 games, and none waits at the end. Deja vu opens after 7 seconds during an analysis. Before, it was not there after 50.
**Considered:** A fixed pause of a minute (too long for a player with 50 games, where everything takes a moment). Stopping the reports until the analysis ends (that can be an hour).
**Trade-off:** During a long analysis some numbers are up to a minute old. The list on the Games page still follows every game.

## D-534: The page says when your results disagree with Stockfish

**Chose:** When you score at least as well with the usual mistake as with the better move, the entry says so: "Your results don't show it so far: you score 63% with Nf3 and 59% with exd5." Both moves need 20 games. The numbers are those of the table of moves below.
**Why:** The most expensive entry on Haseeb's page said that a move "has cost you about 13.9 points". The table below it showed a better score for that move. Both are true. Stockfish expects the best answer, and opponents at his level often don't find it. Without a word about it, one of the two numbers looks wrong.
**Considered:** Taking such entries off the list (stronger opponents will find the answer, and the player should decide). Lowering the cost by the results (then nobody could say what the number means).

## D-540: The API only answers our own site

**Chose:** With `PROXY_SECRET` set, the API answers 403 to every request that doesn't come through the Cloudflare proxy, except `/health`. Cloudflare forwards only the paths in `apps/web/public/_routes.json`. The login is checked before the body is read, and the routes for strangers take at most 4 KB.
**Why:** AI attack tools read the public code and try every address by machine. The API has an address of its own at Vercel, where Cloudflare doesn't stand in front and the visitor's real address is unknown. Requests for made-up paths should not cost any of the 100,000 free function calls a day.
**Considered:** Vercel's firewall (every visitor comes from Cloudflare's addresses, so it can't tell them apart). A captcha (Cloudflare Turnstile): one more service on the page, and it probably clashes with the headers Stockfish needs.
**Trade-off:** A new route needs a line in `_routes.json`. `bots.test.ts` fails if it is missing. If the secret differs between Cloudflare and Vercel, accounts stop working.

## D-541: Limits for the whole site, and a pause for probing

**Chose:** After 30 refused requests (400, 403, 404) in 10 minutes an address is paused for 15 minutes. All visitors together can make 100 accounts with a password per hour, and none when the database is over 400 MB of its 500. These pauses, and 200 wrong passwords in an hour, send one report to Sentry.
**Why:** A bot with a thousand addresses stays under every limit per address. Our own site almost never causes those answers, so many of them mean that someone is trying things out.
**Considered:** Counting probes in the database (every junk request would cost a write). In memory each copy of the API counts for itself, which is weaker but free.
**Trade-off:** People behind one shared address share the pause. They can still train, because everything but the account works without the API. A bot can use up the 100 sign-ups. Log-ins and Google still work then.

## D-542: Leaked passwords are refused

**Chose:** A new password is checked with "Have I Been Pwned". Only the first 5 characters of its SHA-1 hash are sent. If the service doesn't answer in 1.5 seconds, the password is allowed.
**Why:** Bots try passwords that leaked from other sites. One login that is used twice is enough.
**Considered:** A bigger list of our own (hundreds of millions of rows). Refusing sign-ups while the service is down (then their outage is ours).

## D-543: Deleting an account needs proof

**Chose:** Deleting the account asks for the password. An account with only Google needs a login from the last 15 minutes, also for setting a first password.
**Why:** A login cookie can be stolen, and a computer can be left unlocked. What can't be undone should need more than that. The check has to be in the API, because a bot never opens the page.
**Considered:** A confirmation email (we have no email service).

## D-544: PKCE and a nonce for the Google login

**Chose:** The browser that starts a Google login keeps a secret `verifier` and a `nonce` in its cookie. Google gives the login only for that verifier, and writes the nonce into its answer.
**Why:** `state` already stops another site from starting a login. These two make a stolen code or an answer from another login useless. It is the current advice for OAuth.
**Considered:** A login library (more code from others for 20 lines).

## D-545: New packages wait three days

**Chose:** pnpm refuses package versions younger than 3 days, versions with weaker proof of origin than before, and code from outside the npm registry. A weekly GitHub job looks up our packages in the list of known holes. CLAUDE.md has short safety rules for AI sessions.
**Why:** Stolen packages are usually found within days. AI sessions read web pages and issues, and text there can try to give them orders.
**Considered:** Dependabot pull requests (many small updates to look at).

## D-550: A puzzle needs a clear answer

**Chose:** For every serious mistake the engine looks at the four best moves. A move is "good" if it loses less than 10 points of win chance against the best one, the same rule that judges your answers. With one to three good moves the mistake is a puzzle. With four or more it stays a mistake in the lists and the stats, but it is no puzzle. A puzzle with one good move says "Find the only good move". Two new themes: "Only one good move" and "Defend a worse position".
**Why:** We looked at 115 real mistakes. In 43 there was one good move. In 44 there were four or more, and in 20 of them at least eight. There you can solve the puzzle with almost any calm move, so it teaches nothing.
**Details:** The number is `goodMoves` on a mistake, and it needs no new database version. Mistakes from before are checked in the background, newest games first, with one engine that waits while any other engine works. A puzzle that comes up before that is checked first. A puzzle you retired stays retired. The Deja vu session keeps every mistake you repeat, also with many good moves: there the lesson is to stop playing your usual move. If a filter has only unclear puzzles, they are shown, because an empty page helps nobody. Nothing changes in the API: a device works out the number itself. (Since D-614 the number goes to the account.)
**Considered:** Only puzzles with exactly one good move (that drops 6 in 10, and many of those with two or three are good lessons). Comparing only the best two moves (it can't tell two good moves from twenty). Eight moves instead of four (they agree in 96%, and it takes twice as long).
**Trade-off:** About 4 in 10 mistakes no longer become puzzles, so a player has fewer. Analysis takes about half a second more per serious mistake.

## D-551: One set of engine numbers

**Chose:** The game review reads the game's saved analysis. If there is none, it makes the normal one, with several engines on this one game, and saves it for the whole app. Then it looks for the second-best move only where the played move could be brilliant or great. That is all it keeps for itself (`seconds` in `gameReviews`). This replaces the scan of D-052 and the copying of D-430.
**Why:** The review had its own scan with two lines per position. Two runs of the engine differ a little, so one move could lose 19 points in the review and 21 on the Mistakes page. And the engine did the same work twice.
**Details:** `loadReview` can't use an analysis from before Dec 16 (no lines), with another depth, or without the earlier moves in a game that repeats positions (D-274). Such a game is analyzed again, and the new analysis replaces the old one. Old rows in `gameReviews` are ignored, except a deep scan. The deep scan is still separate and changes no stats (D-370). The code that counted old reviews at the start is gone.
**Measured:** The review of an analyzed game opens in about 1.3 seconds the first time, and at once after that. Before, it scanned the whole game again.
**Considered:** Two lines everywhere in the normal analysis (nearly double the time for every game, for labels only the review shows).
**Trade-off:** A review made only by an older version is made again when you open it.

## D-552: Explanations name the pieces

**Chose:** A tactic is explained with its pieces and squares: "Fork: Bxe7 attacks your rooks on d8 and f8 at once." The functions that find a tactic return what they found (`TacticProof`), and `tacticText` writes the sentence.
**Why:** "This allows a fork" makes the player search for it. The code already knew the squares and threw them away.
**Details:** The labels follow the same rules as before, so no saved label changes. The sentences are made when they are shown, so old mistakes have them too.
**Considered:** Texts from a language model (it costs money, and it can say things about the board that aren't true).

## D-553: The Puzzles page has one reducer

**Chose:** Everything the Puzzles page knows is one object, and `puzzleReducer` is the only place that changes it (`puzzle-state.ts`). The hook `usePuzzleRun` does what takes time: load the queue, ask the engine, save the result. The page only draws. In the game review, what the board shows is a pure function too (`review-board.ts`), and the panels have their own files.
**Why:** `PuzzlesPage` had 26 states in 900 lines. Going to the next puzzle meant more than ten calls, and forgetting one left something of the old puzzle on the page. Now a new puzzle starts from `onBoard(puzzle)`, so nothing can be left over. The rules can be tested without a browser or an engine.
**Considered:** A state library such as Zustand or XState (one page doesn't need a package). Only cutting the file into smaller ones (the 26 states would still depend on each other).
**Trade-off:** One more step to follow: the page sends an action, and the reducer decides. The engine's answers still need a check that the puzzle is the same (`turn`, D-440), because a reducer can't wait.

## D-554: Folders by feature

**Chose:** `apps/web/src` has a folder for each part of the app: `puzzles`, `review`, `dejavu`, `openings`, `mistakes`, `games`, `progress`, `home`, `win`, `settings` and `account`. Four are shared: `engine`, `board`, `data` (the browser's database and the big sums) and `ui`. What starts the app stays at the top.
**Why:** There were 73 files side by side, and one feature was spread over `pages`, `components` and the top folder. Now you open one folder to see one feature.
**Considered:** Index files that say what a folder shows to others (they can pull a whole folder into the first download). Lint rules for who may import whom (not needed at this size).
**Trade-off:** `git blame` needs `--follow` for older changes. The notes in `docs/archive` still have the old paths.

## D-555: The best move, one press away on every move

**Chose:** A "Best move" button in the row of step buttons of the game review. It puts the engine's move on the board with a star, and says how much of the winning chance it keeps. A second press goes back. It is there for every move that wasn't the engine's first choice, also good and excellent ones, and so is the green arrow. Not for known opening moves, forced moves and moves that were the best.
**Why:** Haseeb asked for it. The better move was only shown on errors, as an arrow that starts on a square the piece has already left, and as a small button in a list. Chess.com has a "Best" button and a [green arrow for the best move](https://support.chess.com/en/articles/17665907-what-do-the-colored-arrows-in-game-review-mean) when you didn't play it.
**Considered:** Showing the position before the move with the arrow (then you no longer see what was played). A setting to turn the arrow off, as on Chess.com (one more switch, and nobody has asked). A button on book moves (at depth 14 the engine's favorite among good opening moves means little).

## D-570: The demo is one player's 150 games, analyzed before they ship

**Chose:** "Try it with sample games" loads 150 rapid games of one player with their engine numbers in the file (`public/sample/demo.json`), and opens Deja vu. The games are from the open Lichess data (CC0). Names are replaced, dates are made new, and nothing in the project says who it was. The player was picked because the same mistakes come back clearly.
**Why:** The old demo had four games. It showed puzzles, but Deja vu needs many games, so a visitor never saw the one thing other apps don't have. Analyzing 150 games in the visitor's browser would take many minutes.
**Considered:** Haseeb's own games (they would be public for good). Made-up games (nobody makes real mistakes in them). Shipping finished mistakes and lists too (they would go stale with every rule we change, so the browser works them out from the engine numbers). The number of good moves per mistake is in the file, because only the engine can count them (D-550).
**Trade-off:** A bigger download, but only for someone who presses the button. After a change of engine or depth the file has to be made again with `scripts/build-demo.ts`.

## D-571: The demo never leaves the browser

**Chose:** Before each sync, everything about demo games is taken out of the queue (`dropDemo`). Removing the demo on Settings asks the server nothing.
**Why:** A visitor may try the demo and then sign up. A stranger's mistakes must not follow them to every device.
**Considered:** Checking at every place that queues something (there are many, and a new one would forget it).

## D-572: Four pages in the menu, the rest under More

**Chose:** Home, Puzzles, Deja vu and Games are in the menu. More opens a list with Mistakes, Progress, Openings, Clock, Import and Settings, each with a line that says what it is for. The review opens from a game. No page is removed and no address changed.
**Why:** Five groups with pages inside them showed a newcomer everything at once. Home already gives the one answer to "what should I do now?", so Insights, Tutor and weak spots can wait.
**Replaces:** The five groups of D-472. The bar at the bottom of a phone stays.
**Considered:** Showing more pages the longer someone plays (then the menu moves, which D-472 ruled out). Deleting pages (they are useful to those who look for them).

## D-573: Three training sessions first

**Chose:** The Puzzles page shows Daily review, Training priority and Deja vu. The others are in "More ways to train".
**Why:** On a laptop the list was cut off at the bottom of the window, and a list of seven is a question and not an answer.

## D-574: A puzzle says where it comes from before you move

**Chose:** Until the first move, the panel beside the board shows the game: opponent, date, move number, time left and the last moves. Also: the review shows whole names, and the rank numbers on the board are dark on every square.
**Why:** The panel was empty just when the player looks at it. "This is my game from last week" is what makes these puzzles different.
**Considered:** Tips for the tactic (that gives the answer away, and Haseeb said no to tips).

## D-575: One headline, and where the data lives

**Chose:** Everywhere the same sentence: "Movetrace finds the mistakes in your own Chess.com games, turns them into puzzles, and brings them back on a schedule until you get them right. Free, with no limit." The first page also says that games and analysis stay in this browser, and that an account syncs puzzles and progress only.
**Why:** The app, the README and CLAUDE.md each promised something else. And someone who changes to a phone should not be surprised that the games are missing there.
**Considered:** Deja vu as the headline (a newcomer has to have it explained first). Syncing the games (with their engine numbers about 100 MB for a player with 5,000 games, and the free database has 500 MB for everyone).

## D-576: The Deja vu session trains what the Deja vu page lists

**Chose:** A puzzle counts as Deja vu when its mistake is in one of the page's entries: made twice or more, in the same or nearly the same position, from the first move on. Mistakes in positions and pawn structures you often reach still count, as before (D-028).
**Why:** The demo showed it. The page listed 20 repeated mistakes, and the session beside it said "none now". The old rule skipped everything before move 6, but that is where openings repeat.
**Considered:** Only lowering the old rule to move 1 (it still missed mistakes in nearly the same position).

## D-590: The build changes the database, not the API

**Chose:** The build command on Vercel is `pnpm build && pnpm db:migrate`. The API no longer runs migrations when a copy of it starts, and the lock from D-201 is removed. `migrate.ts` does nothing in a build that is not for production. `server.ts` (Docker, local) still migrates at its start.
**Why:** Every new copy of the API asked the database about migrations before its first answer. Two copies needed a lock to take turns, and a broken migration would have stopped the live API. Now it runs once per deploy. If it fails, the build fails and the old version stays live. Vercel's free plan [runs one build at a time](https://vercel.com/docs/builds/build-queues), so two can't meet.
**What D-201 had against it:** A build that fails later has already changed the live database. So the migration is the very last command. And our migrations only add things or loosen a rule, so the old code works on the new database.
**Considered:** A job in GitHub Actions (the address of the live database would be a secret in a second place, and Vercel would not wait for the job). Keeping the lock as well (about 30 lines against something that can't happen now, and if it did, one build would fail and nothing else).
**Trade-off:** Migrations may only add. Renaming or removing takes several deploys (note 117). If Neon is down during a deploy, the deploy fails and has to be started again. Going back to an older version doesn't take the database back.

## D-591: Old reviews and the diary go to an archive

**Chose:** `docs/archive/` holds finished plans, reviews and the December diary. `progress.md` says only what is true now. `top-decisions.md` names the ten decisions that shaped the app. Learn notes, glossary and interview questions stay where they are.
**Why:** `progress.md` had 720 lines and still said that PR 52 was waiting, though it was live. Nobody could tell current pages from old ones.
**Considered:** Deleting the old files (other notes point to their numbers). Shortening `decisions.md` itself (code comments and notes point to entries all over it).

## D-600: An installable website, not separate apps

**Chose:** Movetrace can be installed from the browser on Windows, Mac, Linux, Android and iPhone. It is the same site, with a manifest and icons. One codebase, no store, no cost.
**Why:** Haseeb asked for an app for PC and mobile. The site already worked offline (D-280) and on phones (D-472), so only the name, the icons and the install step were missing. An update reaches every device at once.
**Considered:** Tauri or Electron for the PC and Capacitor for phones (two more builds to sign, test and update, for the same pages). Google Play with a wrapper around the site ([Trusted Web Activity](https://web.dev/articles/using-a-pwa-in-your-android-app)): it costs $25 and a new developer needs 12 testers for 14 days. Apple's store costs $99 a year. Both stay possible later, on top of this manifest.
**Trade-off:** Nobody finds Movetrace in a store. On an iPhone the app has a storage of its own, so games have to be imported there again.

## D-601: The install button, or the steps for this browser

**Chose:** Settings has a "Movetrace app" section, and More leads to it. In Chrome and Edge a button opens the browser's install window (`beforeinstallprompt`). Elsewhere the page says in which menu it is. Nothing pops up by itself.
**Why:** Only Chromium browsers let a page open the install window. On an iPhone it is hidden in the Share menu, so people need to be told.
**Considered:** A banner on Home (one more thing before the puzzles). Leaving it to the browser (few people know the icon in the address bar). The new `navigator.install()` (Chromium only too, so it gains nothing here).

## D-602: "Update ready" for an app that stays open

**Chose:** When the player comes back to the window, the app asks the site at most once an hour for its newest file list (`/sw.js`). If its own files are not in it, the header offers "Update ready", which reloads. The offer waits while an import or an analysis runs.
**Why:** An installed app is not reloaded for days, and on a phone it has no reload button. The player would keep an old version without knowing.
**Considered:** Reloading by itself (it could cut off a puzzle). Watching the service worker for a new version (it also changes right after a normal visit that already has the new page, so it would offer an update for nothing).

## D-610: A locked phone pauses the analysis and does not break it

**Chose:** While an analysis, a deep scan or an import runs, a phone's screen stays on (Screen Wake Lock). If the phone is locked anyway, the search waits and goes on. The hang guard counts ten steps of six seconds and doesn't read a clock, so an hour of sleep is one step. "Minutes left" leaves out silences of more than 15 seconds.
**Why:** A phone freezes a page whose screen is off. When it woke up, the 60 seconds of the hang guard were over, so a healthy engine was thrown away and the game started again. After two locks the game was marked as failed. The hour also counted as work, so the time left became nonsense.
**Considered:** Asking the browser whether it was frozen (the `freeze` and `resume` events exist only in Chrome). Analyzing on a server (costs money, and the free plan has no room for an engine). Keeping a computer's screen on too (a computer works on with the screen off).
**Trade-off:** In a hidden tab the browser rings timers once a minute, so there a dead engine is noticed after 10 minutes and not after one.

## D-611: A run goes on after the page was closed

**Chose:** The games of a run are noted in the browser with the time it started. If the page goes away before the end, the next visit analyzes the games that have no analysis since then. Stop forgets the note. Two tries in a row without one finished game end it. A lock makes sure that only one tab does it.
**Why:** A phone throws away pages that wait in the background. The finished games were safe, but the player had to notice and press Analyze again.
**Considered:** A question first ("Go on?"). The player had already asked for it, and Stop is in sight. Saving the state inside a game (a game takes seconds, so nothing worth keeping is lost).

## D-612: The engine's results go to the account

**Chose:** A synced game carries what the engine said about each position: a score and a line. The server checks it, packs it, and keeps one row per game (`game_analyses`). Another device first gets a list of the games with results. It fetches the results for the games it has, 100 at a time, right after an import. The moves still come from Chess.com.
**Why:** On a new device every game had to be analyzed again, hours of work for a phone. D-575 left this out because it reckoned with 100 MB for 5,000 games. Measured with 5,000 games in a real Postgres it is 7 MB with the index, because the results pack well (1.1 KB a game).
**Rules:** Results are sent together with the mistakes they belong to, so they can't drift apart. When an older version of the app replaces the mistakes without results, the stored ones are deleted. A device takes results only after it has read the mistakes. An account may store 30 MB of them, about 25,000 games. When the database is nearly full, results are left out and the rest is still saved.
**Considered:** The moves on the server too (more personal data and more room, and Chess.com has them for free). One row per position (400,000 rows for 5,000 games, and nobody asks for a single position). Packing in the browser (then the server would store bytes it can't check). Everything in `/sync/changes` (1,000 games are 3 MB, also for devices that already have them).
**Trade-off:** Deep scans don't sync. A new device still has to import, which is one press since D-630. Players who had an account before send their results once, after the update.

## D-613: A shared Chess.com game opens in its review

**Chose:** The manifest has a `share_target`, so the installed app stands in the share list of Android and Windows. A share opens the site with the shared text behind the address. The app takes the game's number out of the text, looks in this browser, and imports the newest games when the game is missing. Then the review opens. Where sharing doesn't exist, a field on the Games page takes the link.
**Why:** The moment to review a game is right after it. Before, that took four steps: open the app, import, find the game, open it.
**Rules:** Only the player's own games, because Chess.com has no address for a single game, only for a player's month. An account that was never imported in this browser is not imported by a share: that could be thousands of games. The service worker asks the site for the plain page, so the shared text stays on the device.
**Considered:** A share by POST (needed for files only, and it doesn't work before the service worker runs). Reading the moves from a shared PGN (then the game would be there twice after the next import). Asking Chess.com's own website for a game by number (not a public API, and browsers block it).
**Trade-off:** Chess.com can publish a game hours after it was played. Then the page says so and offers to try again.

## D-614: The number of good moves goes to the account

**Chose:** A mistake syncs with the number of good moves in its position (D-550). The account keeps it, and other devices get it. Browsers send the numbers they already have once, after the update. So the sentence in D-550 that a device works out the number itself is out of date.
**Why:** The reminder (D-615) says how many puzzles are due. About 4 in 10 mistakes are no puzzle, because four or more moves were good, and only an engine can tell. The server has none. It would write "14 puzzles are due" while the app shows 8.
**Rules:** A device that doesn't know the number can't delete it. The old numbers only go to a server that answers `goodMoves: true`, because the web app and the API don't go live at the same moment.
**Considered:** Counting every due mistake (wrong for nearly everyone). The browser tells the server how many are due (only right until tomorrow, or until another device solves some).
**Also:** A new phone doesn't have to count thousands of old mistakes again.

## D-615: One reminder a day, by push

**Chose:** In Settings, Training, the player picks an hour. This device then gets at most one message a day, also while Movetrace is closed. It comes only when puzzles are due and the player hasn't practiced that day, on any device. After three without practice it stops until the player practices again, and the third one says so. It is off until someone turns it on.
**Why:** Spaced repetition works only if you come back on the right day, and point 6 of the outside review was that nothing brings you back. An email needs a service with an account that only Haseeb can make. A push message needs no email address and costs nothing.
**How:** A closed page can't run a timer, and Chrome [gave up](https://developer.chrome.com/docs/web-platform/notification-triggers) on alarms for websites. So a server has to send it. [Vercel Schedules](https://vercel.com/docs/schedules/limits) starts a small function once an hour. It counts the due puzzles with the same code from `packages/core` as the app. The message goes through the browser's maker (Google, Mozilla, Microsoft or Apple), locked so that only this browser can read it.
**Rules:**

- The key that signs the messages is made from `PROXY_SECRET`, so there is no new secret to set up. If that secret changes, a browser gets a new address the next time the app opens.
- We send only to addresses of these four makers. The address comes from the browser, so without the check a stranger could make our server call any address.
- A reminder belongs to a login. Logging out ends it, also from another device. While it is on, each start of the app makes the login last another 30 days. Otherwise the login would end after 30 days, and the reminder with it, without a word.
- It is noted as sent before it is sent. Vercel may start a run twice, and one reminder too few is better than two.

**Considered:** The package [web-push](https://www.npmjs.com/package/web-push) (it brings 16 other packages for what is about 100 lines with Node's own `crypto`, and the example in the standard is one of our tests). Vercel's older Cron Jobs ([once a day](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing) on the free plan, so one time zone would get it at the right hour). GitHub Actions on a timer (the secret would be in a second place, and [GitHub](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows) can start late, skip a run, and turns it off after 60 days without a commit).
**Trade-off:** Schedules are in beta, so they may change. A reminder comes up to 15 minutes after the hour. On an iPhone it works only in the installed app. Looking every hour wakes the free database, which uses about 15 of its 100 hours a month.

## D-620: The last answer is shown at once

**Chose:** The worker for the big sums keeps its last answers in the browser's database (table `answers`, version 14). Deja vu, "This week", the numbers on the home page, the training sessions, the puzzle themes and the Openings overview show the last answer first. The new one takes its place when it is ready.
**Why:** An app that was closed starts from nothing, and on a phone that is every time. With Haseeb's 4,887 games Deja vu then took 4 seconds on our test computer, and 8 at half its speed, which is closer to a phone. In most cases nothing had changed since the last time.
**Measured** (second start, same games, at half the speed of our test computer):

| What                      | Before | Now   |
| ------------------------- | ------ | ----- |
| Deja vu                   | 8.1 s  | 0.8 s |
| "This week"               | 11.0 s | 1.1 s |
| Sizes of the sessions     | 8.8 s  | 0.8 s |
| Repeated opening mistakes | 10.9 s | 0.7 s |
| Openings overview         | 3.3 s  | 0.6 s |
| Numbers on the home page  | 1.7 s  | 1.0 s |

**Rules:** Only the answer to the question a page starts with is kept, not one for every filter. An answer from another version of the app is not used, because its form may differ. "This week" from yesterday is not used either: it counts other days. When new Deja vu lists arrive, the entry that is open stays open. Removing games removes the answers.
**Considered:** Keeping an answer and not working it out again when nothing changed (a missed change would then stay wrong for good, and here it is right after some seconds). Only making the sums faster (D-529 to D-533 did that; with 5,000 games some seconds are left). Keeping the whole list of opening games (17 MB, reading it is as slow as the sum).
**Trade-off:** For some seconds a page can show numbers from the last visit.

## D-621: The Openings overview is worked out in the worker

**Chose:** The worker finds the lines that go badly or well, the repertoire and the repeated mistakes, for all games and for each time control. The page gets only the rows it shows.
**Why:** The page got every game from the worker, 17 MB with 5,000 games. Unpacking and counting them stopped the page for most of a second on a phone.
**Details:** The table and the explorer still get every game, because there you can look into any of them. They are other views of the page, so they load only when you open them.
**Considered:** Asking the worker again for each filter (a filter is a click, and a click should answer at once).

## D-622: The app starts from its own copy

**Chose:** The service worker answers a start with the newest complete set of files it has. The browser looks for a new version in the background. When all its files are here, the header offers "Update ready". A reload still asks the site first. This changes one rule of D-280.
**Why:** The page came from the site at every start, although every other file was here already. With 300 ms of delay, as on a weak mobile connection, the first text came after 1.8 seconds. On a connection that is there but silent it took 5. Now it takes about 0.3 seconds on any of them.
**Rules:** Only the page at `/` starts this way. A set counts only when it is complete, and it names its own files, so the page and its files always belong together. The fear in D-280 was being stuck on an old version. Three things rule that out: the browser fetches `/sw.js` again at a start, the page asks for a newer version after a minute and then every hour it is used (D-602), and a reload goes to the site.
**Considered:** Asking the site and using the saved page after half a second (every start on a slow connection would wait that half second, and on a good one it gains nothing). Loading the new version by itself (it could cut off a puzzle).
**Trade-off:** After a deploy, a player sees the old version until they press "Update ready" or start the app once more.

## D-623: The daily review ends at the daily goal

**Chose:** The daily review is as long as what is missing to today's goal. With the goal reached it is a goal long again. The home page's "Start training" is the same session. Its end says how the goal stands.
**Why:** The panel said "Puzzle 1 of 300", because 300 is the most the queue holds. Nobody solves 300 puzzles in a day, so the end with the summary never came. A session needs an end you can reach. This replaces a sentence of D-044.
**Considered:** All puzzles that are due (Haseeb has hundreds, and it is the same endless list). A fixed 15 like the other sessions (the player has picked a goal in Settings, and two numbers for the same thing would confuse).
**Details:** Every third puzzle is still a review (D-220). The open queue without a session no longer says "of 300" either.

## D-624: Back closes what is open

**Chose:** On a phone, Back closes the menu, a question, the promotion picker, a drill, or a line you play out in the review. Only when nothing is open it leaves the page. In the installed app, pulling the page down no longer loads it again.
**Why:** In an app, Back is the button people press to close something. Here it left the page and the puzzle with it. Pulling down is how you scroll up, and in the app one pull too many started it from nothing, in the middle of a puzzle.
**How:** `useBackCloses` uses [CloseWatcher](https://developer.mozilla.org/en-US/docs/Web/API/CloseWatcher), which browsers made for this. One hook, used in six places. On a computer Escape does the same.
**Considered:** An entry in the browser's history for every open menu (the usual trick; then Forward opens menus again, and our own scroll memory from D-473 would get in the way).
**Trade-off:** Chrome has CloseWatcher since version 126, Firefox since 149, and Safari since 27.3, which came out this month. In older ones Back works as before. In a browser tab you can still pull to reload, because people know it from there.

## D-625: A small screen belongs to what you came for

**Chose:** Four changes for phones.

- On its side, a phone shows the whole board, with the status, the buttons and the reasons in a column beside it. The menu moves into a slim header. The same goes for any window lower than about 480 pixels.
- Upright, the review shows why a move was bad before the row of tools.
- The filters of a list are one row you can push sideways. "Show all games" stays in sight.
- Typing a move and pasting a link are one press away and no longer always there. On a computer nothing changes.

**Why:** In a window as low as that of a Redmi Note 10 Pro on its side, the board began at pixel 147 of 370 and was cut off. On the Games page the first game began at pixel 720 of 830, so you saw filters and hardly a game. Now it begins at 558, and two games and a part of the third are in sight.
**Considered:** Hiding the filters behind a button (D-475: you don't find what you don't see). Locking the app upright (some people hold it on its side). A smaller board so that everything fits upright (the board is what you came for).
**Rules:** The media query in `BoardStage.tsx` and the ones in `board-stage.css` must name the same sizes, or the panel lands in the wrong place. `e2e/small-screen.spec.ts` checks three sizes.
**Also:** The Games table may be 70rem wide on a computer. Then an opening's name fits in one line, and 245 of 300 rows are 41 pixels high. Before, they were 131.

## D-626: One listener for N and Enter

**Chose:** Both puzzle pages use `useNextKey`. It listens for as long as a puzzle is over.
**Why:** While the countdown to the next puzzle ran, the first press of N only stopped the countdown. You had to press twice, after every solved puzzle. Two listeners heard the same key. The first one stopped the countdown, React drew the page, and that took the second listener away before the browser came to it.
**Considered:** Changing the order of the two (it works until someone adds a third).

## D-627: Explanations name a threat of checkmate

**Chose:** If the better move threatens checkmate in one, or stops such a threat, the explanation says so: "Instead, Nb4 was better. It threatens checkmate with Nd3."
**Why:** We played through 12 puzzles. In 3 of them that threat was the whole point, and the text only spoke of pawns. A sentence that leaves out the reason teaches the wrong thing.
**How:** `mateFacts` lets the other side pass and looks for a move that is checkmate. It says nothing after a check, because then the other side can't pass, and nothing when the threat was there before the move.
**Checked:** With python-chess, a chess library by other people, on 1,490 moves from 497 real mistakes. 60 such sentences, none wrong and none missing. 37 of the 497 mistakes now name a checkmate.
**Considered:** Threats of mate in two (needs a search, and a sentence about it is hard to follow). Threats to win a piece (often the opponent has an answer, so the sentence would be half true).

## D-628: A game's moves are read when its line is on the page

**Chose:** Each line of the Games page works out its own opening name and number of moves. The first 40 lines are drawn first, the other 260 right after.
**Why:** The page read the moves of all games before it drew the first line. With 4,887 games that took 0.7 seconds on a slow phone, at every visit.
**Measured** (from the press to the first game): 344 to 217 ms on our test computer, 1,123 to 607 ms at a quarter of its speed. On a second visit 181 to 49 and 732 to 131. The longest time the page stood still went from 543 to 148 ms.
**Considered:** Drawing only the lines in view while you scroll (a package or much code, and then the browser's own search finds only what is in view).

## D-629: What you reach on one device counts on the others

**Chose:** Drills, games won back, Lichess puzzles and both puzzle ratings go to the account. A device sends what is new there. The server puts it together with what the account has, and every device does the same with what it reads. Both use `mergeResults` in `packages/core`. The daily goal of the account now also reaches a device that had a goal already.
**Why:** On a second device a finished drill came back, the home page asked for a game you had won back already, and both ratings started over from your game rating. Settings said that your progress follows you, and a part of it didn't.
**Rules:** The outcome is the same in any order, and sending something twice changes nothing. So no device has to be the right one, and nobody has to ask the player.

| What           | When two devices differ                                                                      |
| -------------- | -------------------------------------------------------------------------------------------- |
| Drill          | The newer round says how many clean ones there are in a row. A finished drill stays finished |
| Game won back  | Clean on one device is clean. "It never was a win" stays, because that is about the position |
| Lichess puzzle | The last try counts                                                                          |
| Rating         | The one with more puzzles behind it                                                          |

**Details:** The table `training_results` has one row per player and kind, with the whole list as JSON. A time from a clock that runs ahead counts as now. Games of the demo stay in the browser (D-571). In a browser where somebody else was logged in, nothing from before goes to your account until you say so (D-344). The rating there is made of both players' puzzles, so it stays there too.
**Measured** in a real Postgres: 40 uploads at the same moment, and all 40 results were there. The longest lists the server takes (5,000 drills, 5,000 games, 3,000 Lichess puzzles) are 1.2 MB. Saving them takes 0.17 seconds and 134 KB of room, and one more puzzle after that 0.03 seconds.
**Considered:** A row for each result (the lists are always read as a whole and have a limit, so it would only add pages, ids and a count). The last device wins (a drill on the phone would delete the one on the laptop). Working out the rating again from all attempts on each device (exact, but it starts from the ratings of your games, and a new device has no games yet).
**Trade-off:** If you solve puzzles on two devices without a connection, the rating counts those of one device only. XP, the streak and the review dates count all of them. One new result makes the other devices read the whole list of its kind again.

## D-630: A new device greets a player it doesn't know yet

**Chose:** Three changes for the first minutes on a second device.

- The first page has "Log in" at the top right, for as long as nobody has used Movetrace in this browser.
- After the login, Settings shows a row that says "Your games are not on this device yet", with a button that fetches them. Every empty page has the same button and the same reason.
- The home page shows the next puzzle as soon as the account's puzzles are here. It no longer explains what Movetrace is.

**Why:** We logged in on a phone with an account that has thousands of puzzles. The first page only had "Try it with sample games" and "Import games". "Log in" was inside "More". After the login the home page still explained Movetrace to somebody who has used it for weeks, and the pages without games offered sample games.
**Considered:** Fetching the games by itself after a login (D-346 and D-527: the first import stays a press, because it can load 50 MB over mobile data). Keeping the moves in the account too (D-612: more personal data, and Chess.com has them for free).
**Also:** A page without games no longer starts the worker for the big sums. A first visit loads 1,134 kB instead of 1,428, unpacked.

## D-631: The answers for repeated positions go to the account

**Chose:** A sync sends what the engine said about the positions you repeat (D-520), and takes what your other devices found. The server keeps one packed row per upload, with up to 1,000 positions (`repeated_positions`). Every sync says which upload was the last one, so a device asks for answers only when there are new ones.
**Why:** The check runs on every device. For Haseeb's 4,887 games it is 6,446 positions. That took six and a half minutes on our test computer, and a phone is slower and gets warm. The laptop has the same answers, because the same engine searches equally deep.
**Measured** with these games on two browsers: the laptop sends 7 uploads of 110 KB, each in 0.03 seconds. The phone reads all answers in two requests, 720 KB together, and never starts its engine. In a real Postgres, 40 uploads at the same moment took 0.3 seconds, and nothing was missing.
**Rules:** An account may keep 5 MB, about 200,000 positions. Without room the server drops the upload and says nothing, because every device can find the answers itself. Each upload names its depth, so a later version of the app can search deeper and leave the old answers alone. What was found while somebody else was logged in stays in the browser (D-344). Deleting one Chess.com account deletes all answers, because they don't say whose games they are from.
**Considered:** One row per position (6,446 rows with keys of 60 letters, and nobody asks for a single one). One row per player with everything in it (each new answer would write half a megabyte again). Positions of all players in one table (a second player would find the common openings ready, but then the table shows what others play, and one wrong answer would reach everyone).
**Trade-off:** Two devices that search at the same moment both send the same positions. They take the room twice and do no harm.

## D-632: Our own reader for the positions of a game

**Chose:** `quickKeys` reads the moves of a game and writes down the key of every position, without chess.js. If anything is unusual, such as a game from a set-up position, it returns nothing and chess.js reads that game.
**Why:** Before Deja vu, the openings and the advice can say anything about new games, each game is played through once. For 4,887 games that was half a minute on our test computer and more than one on a phone, with "Looking through your games" on the page. We measured where the time goes: chess.js lists every legal move to find out which one "Nf3" is, and does so for 320,000 moves. In a game that was played the moves are legal already. The only question is which knight went to f3, and for that it is enough to look back from f3.
**Measured** (all 4,887 games new, until the list is there):

|                                      | chess.js   | Now    |
| ------------------------------------ | ---------- | ------ |
| Our test computer                    | 32.8 s     | 5.2 s  |
| The same at about a quarter of speed | about 70 s | 13.3 s |
| Per move, reading alone              | 100 µs     | 3 µs   |

**Checked:** The keys are the same, letter by letter, in all 4,889 games Haseeb has played (321,718 positions) and in 2,713 random games (508,409 positions) with castling, promotions, pawns taken in passing and pinned pieces.
**Rules:** One wrong key would put a position where it doesn't belong, so the reader has to be sure. Each move must fit exactly one piece and may not leave the king in check. Otherwise it gives up on that game.
**Considered:** Another chess package (one more dependency for 200 lines, and its keys would have to match those of chess.js anyway). Reading several games at once in more workers (a phone would still do all that work, only hotter). Getting the positions from the server (the moves aren't there, D-612).
**Trade-off:** We own a piece of chess logic that chess.js also has. The test with random games runs with every change and compares both.

## D-633: The player goes first

**Chose:** Engines that work in the background stop while the player waits for an answer or touches the page, and for 0.8 seconds after a touch. Those are the engines for the analysis of games, for the moves you repeat, for nearby positions in Deja vu, and for the number of good moves of old puzzles. On a phone the check of repeated moves also uses only half of the engines you allow.
**Why:** On his phone, Haseeb waited long for "Checking your move" and for the opponent's answer, and Deja vu lagged. Opening Deja vu starts the check of repeated moves (D-520). With his 4,900 games that takes long on a phone, and it used six engines at once. It went on when he opened the puzzles, so one puzzle move had to share the phone with six other searches.
**How:** A search that is stopped is thrown away and done again later. The engine still has what it saw in its memory, so little is lost, and the saved numbers are always from a full search.
**Measured** on our test computer, slowed down to be like a phone, with 4,800 games and the same puzzles:

|                                             | Before     | Now             |
| ------------------------------------------- | ---------- | --------------- |
| Wrong move, until you know, games analyzing | 4.6, 1.7 s | 0.4, 0.6, 0.2 s |
| Wrong move, Deja vu's check running         | 3.5 s      | 0.5, 0.2, 0.3 s |
| Until it is your move again, the longest    | 7.9 s      | 1.7 s           |
| Until it is your move again, usually        | 0.7 to 7 s | 0.65 to 0.75 s  |
| Deja vu, pictures a second while scrolling  | 41 to 44   | 56 to 57        |

The numbers now are D-633 to D-636 together. 0.6 seconds of the answer is a pause on purpose, so you see your own move.
**Considered:** Fewer engines for everything (the analysis would take longer also when nobody touches the phone). Only waiting for the running searches to end (on a phone that is up to a second, with six at once more). Stopping the check of repeated moves on phones (then Deja vu lacks mistakes in games that are not analyzed).
**Trade-off:** An analysis takes a little longer while you use the app.

## D-634: A clear blunder is refused early

**Chose:** The check of a move goes to depth 16 as before (D-190). It ends at depth 12 when the move loses more than 30 points of win chance, and after 400,000 positions in any case.
**Why:** Whether a move is right can hang on a few points, and that needs depth 16. A move that loses a queen does not.
**Measured** with the 531 moves of the accuracy check: ending early changed no verdict. The limit of positions changed one, from "wrong" to "playable". A clear blunder needs about 20,000 positions instead of 190,000.
**Considered:** Depth 12 for everything (59 of 531 verdicts change). Accepting clearly good moves early too (one more weak move gets through, and those are the worse error).

## D-635: The answer is worked out while you think

**Chose:** While you look for the move, the engine already searches the position after the right move and the opponent's reply. Then it looks at the move from your game, the most likely wrong one. If you play another move, that search stops and yours starts. In puzzles the opponent's piece also moves as soon as the reply is known, before the next question is ready.
**Why:** After a right move the engine had to search one or two positions before you could go on. The board stood still with nothing to see.
**Considered:** Taking the numbers from the stored line without a search (its later moves are searched less deeply, D-170).
**Trade-off:** Some searches are never needed. Each is about a second on a phone.

## D-636: The result shows before it is saved

**Chose:** After the last move the puzzle says at once that it is solved. XP, rating and the next date follow when they are saved.
**Why:** Saving waits its turn when an analysis writes to the same tables. That took up to 5.8 seconds in our test, with "Checking your move" on the page.
**Rule:** The session counts the result also when you are on the next puzzle already.

## D-637: Deja vu draws less for each tap

**Chose:** On a phone the browser skips the lines of the list that are off the screen (`content-visibility`). The reasons for a wrong move are worked out once, not twice. The board isn't drawn again for every new line of the live engine.
**Measured** like D-633: a tap on the next position showed after 0.29 to 0.5 seconds, now after 0.15 to 0.18.
**Considered:** Showing 10 entries with a "Show all" button (one more press, and the browser does the same by itself).

## D-640: A drill asks for each move once

**Chose:** A drill is done after one right round. After a miss or a hint only the moves that needed help come again, without the moves around them. When the mistake was made in several positions, the drill asks one position for each different good move, at most three. A drill left halfway goes on at the next position.
**Why:** Haseeb asked on Dec 31 why he drills the same moves three times. The three rounds came from D-132: repeating should make the move stick. But the second and third time came seconds after the first, when the answer was still in his head. Most mistakes have one position, so it was the same moves three times. The real proof was never the drill. It is the next game that reaches the position (D-133), and Deja vu still says there if it went right.
**Considered:** Two rounds (still the same moves again). Bringing a drill back on a later day, like a puzzle (a better way to repeat, but a new feature, and serious mistakes are puzzles with a schedule already). Asking nearly equal positions with the same good move (D-232: a new picture of the same idea, but for the player the same exercise).
**Data:** Nothing changes in the database, the account or the backup. `clean` now counts positions that went right. A drill saved as done stays done.

## D-641: Which games an analysis takes

**Chose:** Beside every button that starts an analysis there is a choice: all time controls, or only rapid, blitz, bullet or daily. It is one setting of this browser (`analyzeOnly`), so the home page, Games, Import and the empty pages agree, and so does the analysis that starts by itself. A Games list that already shows one time control uses that one.
**Why:** Haseeb wanted only his rapid games analyzed and found no way. There was one: the filter of the Games list also decided what "Analyze" takes (D-443). But nothing said so, on a phone it is below the button, and the home page didn't follow it. He has 2,214 rapid games among 4,883, so without it more than half of the time goes into other games.
**Considered:** Only a hint at the filter (the home page would still take every game). Checkboxes for several kinds at once (more to read, for a case nobody asked for).
**Trade-off:** The check of repeated positions for Deja vu still looks at all games. It is separate from the analysis.

## D-645: Games with a brilliant move get a mark

**Chose:** A small "!!" in the Games list says who played a brilliant move and opens the review at that move. "With a brilliant move" is one more choice in the filter. The analysis looks for them, and games analyzed before are looked through in the background when the Games page or Insights opens. The answers are in a small table of their own (`brilliants`), a cache of each device.
**Why:** Haseeb asked on Dec 31 to mark games where he or the opponent played something brilliant, and chose this small form. It brings a player back to good games. It doesn't train mistakes, so it got no page and no place on the home page.
**Fixed first:** `isSacrifice` counted a piece as given up when it was only attacked. But a king can't take a defended piece, and a pinned piece can't move. In 320 analyzed games of two public players, nobody could legally take the piece in 15 of 38 brilliant moves. Now only legal captures count. The puzzle theme "Sacrifice" uses the same function, so some puzzles lose that theme and the 120 points of difficulty it adds.
**Measured:** The same 320 games now have 20 brilliant moves in 19 games, known opening moves left out. That is about 1 game in 17. Only a sacrifice needs another search, so it costs 0.03 seconds a game on a cloud computer.
**Agrees with the review:** Both use `reviewGame`, and the review takes the second choices saved here (or the other way round). Otherwise a mark could lead to a move with another label.
**Considered:** A field on the analysis (those are the biggest rows, and writing thousands of them again is slow). Sending the answers to the account (a server change to save a cheap search). Being more generous for lower ratings, as Chess.com is (then the label means something else for each player).

## D-646: The total of brilliant moves in Insights

**Chose:** One line above the questions: how many brilliant moves you and your opponents played in the chosen time control, and in all of them if that is more. It links to the games.
**Why:** Haseeb asked for the total on Dec 31.
**Considered:** A measure like the others, split by phase or opening (about 1 brilliant move in 17 games is too few to compare groups).

## D-650: Playing both sides from a position in the review

**Chose:** When you play on from a position, a switch "Play both sides" makes the other side's moves yours too. The engine still judges every move and names its own choice for the other side, but it doesn't play it. Switching it on takes the engine's last reply off the board, so you can put another one there. Switching it off lets the engine answer your last move. The browser remembers the switch. While you play a line of the engine, a button "Play both sides" does the same from that position.
**Why:** Haseeb wrote on Dec 31 that he wants to try the moves his opponent could have played, not only the engine's best one. A person across the board often plays something else, and the question is then "what do I do against that?".
**Considered:** Only a button "Another reply" for one move (a second press for every move of a longer idea). A list of the engine's three best replies to pick from (still the engine's moves, and a slower search). Sending him to the analysis board, where both sides can be moved already (it says nothing about each move, and you leave the review).
**Trade-off:** With the switch on, the better move no longer starts the engine's line, because that line answers by itself. "Play these moves yourself" still does.
**Also fixed:** While the engine was thinking, a piece could be moved and started a new try from the game's position. The board now waits.

## D-651: Every file of the app comes from the phone's copy first

**Chose:** The service worker answers from its saved copy for every file of the installed version, not only for the start page and `/assets/`. That includes the chess engine, the icons and the demo. A reload still asks the site first, but gets the saved copy after 3 seconds instead of 5.
**Why:** Haseeb wrote on Jan 2 that the app is stuck and slow without internet. In flight mode it was fine. But on Wi-Fi or mobile data that is on and carries nothing, the engine's file was asked from the site, and the site never answered. Every puzzle move ended after 30 seconds with "The engine did not answer".
**Measured** on a computer with a server that stays silent: before, no move was ever judged. Now a move takes 0.04 to 0.4 seconds, the same as in flight mode.
**Safe because** every version has its own set of files, and a new version brings a whole new set. An old engine can't meet a new page.
**Considered:** A short timeout for the engine only (every start would still wait for it).

## D-652: New puzzles by default, the ones you did in "Repeats"

**Chose:** The queue, the daily puzzles and each theme give puzzles you haven't tried. Once you tried one, right or wrong, it moves to a session of its own, "Repeats", when it is due again. A theme shows tried ones only when it has no new ones left. A setting, "Mix in puzzles I did", brings back the old mix, where every third puzzle is a repeat. A wrong try counts at once, so leaving the puzzle and coming back doesn't show it again. The number at "Puzzles" in the menu shows only with the mix on. The daily reminder opens Repeats.
**Why:** Haseeb wrote that the same puzzles come again and again and that it annoys him. It was no bug: D-220 mixed a due one in at every third place. Anki, the best known app for spaced repetition, also lets you choose whether new cards and repeats are mixed.
**Changes:** D-220 and the order of D-623. The schedule itself (1 day, 3 days, longer) is the same.
**Trade-off:** Repeating is what makes a mistake stick, and now it takes one press more. The home page suggests Repeats when nothing new is left.
**Considered:** Never showing a solved puzzle again (then nobody finds out if the lesson stuck). A button "Don't show again" on each puzzle (work for the player, for every puzzle).

## D-653: The newest games first

**Chose:** New puzzles come from the newest analyzed games. In one game the most expensive mistake comes first, and two puzzles of one game stay 10 apart, as before. Grouped by game also starts with the newest game. When a position happened in several games, the newest one is shown.
**Why:** Haseeb asked for it. He remembers last night's game, and a mistake from it says more about how he plays now. Users of another app that makes puzzles from your games ask for the same thing.
**Changes:** D-526, where newer games were only more likely. `freshness`, `shuffledOrder` and the weights by chance are gone. Mistakes you repeat no longer jump ahead; Deja vu is the page for them.
**Considered:** A date filter (one more thing to set, and most people want "newest" anyway).

## D-654: Two nearly equal puzzles count as one

**Chose:** Puzzles with the same side, the same best move and at most 4 squares of difference are one puzzle. The newest one is shown. If you did one, the others don't count as new. Deja vu already uses this rule (`squaresApart`, D-232).
**Why:** After an opening he plays often, the same mistake makes a puzzle per game, with one pawn on another square. The position key says they are different. For the player it is the same puzzle again.
**Limit:** It compares the board and the move, not the idea. The same fork in a different position is still a new puzzle.

## D-655: Less waiting between two puzzles

**Chose:** The next puzzle comes 1.5 seconds after a solve, not 3. The opponent's move shows after 0.3 seconds and the reply after 0.35. The count in the menu reads only the puzzles you tried, not all your mistakes, after each answer. The explanation is worked out once, not for each redraw. A phone gives a short buzz for right and a double one for wrong.
**Measured** with 2,700 analyzed games and a page slowed down 4 times: the page was busy for 3.3 seconds while a puzzle was solved, now 1.9. Not measured on his phone.
**Considered:** Writing the app again with native tools, as Lichess did. That is months of work, and the slow parts were in our own code.

## D-656: Lichess puzzles for flights and trains

**Chose:** Some seconds after the start, the app saves the Lichess puzzles near the player's level, about 400 KB, once. It doesn't do that with the phone's data saver on, or before there are games. If only one of two files of a theme is there, it uses that one.
**Why:** His own puzzles worked offline, the Lichess ones didn't, unless the same file was opened before. The well-known puzzle apps for travelling have everything on the phone.
**Considered:** All 20,665 puzzles with the app's files (2 MB for everyone, most of it far from their level).

## D-657: Small slips of the first 5 moves stay on the Openings page

**Chose:** Deja vu, its news after an import and the home page's advice leave out a mistake before move 6 that loses less than 20 points of win chance on average. One exception: a usual move with at least 5 games and a score under 40%. The Openings page still lists all of them, and its links still open the drill (`isEarlyTrifle` in `spots.ts`).
**Why:** Haseeb wrote that Deja vu shows mistakes from the very first moves, which look childish. D-130 hid early positions only when nothing went wrong there. With two public players (about 890 games each) and the demo, 27 of 49 repeated mistakes were in moves 1 to 5.
**Considered:** Hiding all of the first 5 moves (a real blunder in a trap would be gone). Only the limit of 20 points (in the demo, 5. e5 loses 19.5 points in 14 of 14 games and scores 21%, and it would be gone too).
**Also:** The Deja vu puzzles are the same as before. Each of them is a mistake of 20 points or more.

## D-658: What matters most comes first

**Chose:** The order is the average loss of a mistake, times the square root of how often it happened (5 times at most), times how recent it is. It counts half after 200 games without it, and never less than a quarter. It counts half again when the player scores as well with it as with the better move (D-534). See `weightOf`. The list shows the loss each time in percent. "Most points lost" is still there as a sort.
**Why:** The sum of all points (D-130) put a small slip made 97 times above a real blunder made 3 times.
**Considered:** Only the average loss. Then a slip made twice stood above one made 14 times, and coming back is what Deja vu is about.
**Trade-off:** The number on a row no longer explains the order alone. The home page still compares by points lost in recent games.

## D-659: Later mistakes are grouped by tactic

**Chose:** A new view in Deja vu, "Tactics": mistakes from move 9 on, grouped by what went wrong, when it happened in 3 or more analyzed games. It shows the newest 30 positions, the reason for each, and a button that opens them as puzzles (`sameKind`, `KindView.tsx`, and the puzzle filter `from=9`).
**Why:** The same position hardly comes back after move 8: 2 of 49 repeated mistakes were later. But 162 of the demo's 226 mistakes are from move 9 on. Without this view, D-657 only makes the list shorter.
**Considered:** The same pawn structure (no structure had later mistakes in 3 games). Showing each mistake alone (the Mistakes page does that).
**Trade-off:** In the demo, 102 of 162 later mistakes have no tactic the engine's line can prove, so they are in no group. The page says so.
