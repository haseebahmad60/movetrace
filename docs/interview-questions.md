# Interview questions

Questions an interviewer could ask about this project, with short model answers that point to the real code. Grows with every feature. Say the answers in your own words; don't memorize them.

## Architecture

**Q: Why a monorepo instead of separate repos for the web app and API?**
The chess logic is shared by the web app, the API, the Web Worker and later a mobile app. In one repo, `packages/core` is linked into each app with `workspace:*`, so a change to core and the code using it land in one commit and CI tests them together. Separate repos would need publishing core to npm and keeping versions in sync. See `pnpm-workspace.yaml`, `apps/web/package.json`, and docs/learn/01-monorepo.md.

**Q: Why does packages/core export TypeScript source instead of built JavaScript?**
It removes a build step and a stale-`dist` class of bugs. The cost is that every consumer must compile TypeScript, which ours do (Vite and tsup). Decision D-005, and `packages/core/package.json` `exports`.

**Q: How is the API structured so it's testable?**
`buildApp()` in `apps/api/src/app.ts` creates the Fastify app without listening on a port. `server.ts` calls it and then `listen()`. Tests call `buildApp()` and use `app.inject()` to send fake requests, no network involved. See `apps/api/test/health.test.ts`.

**Q: Why does chess analysis run in the browser and not on your server?**
Engine analysis is the expensive part: about 8,000 positions per 100 games. On a server, that cost grows with every user. In the browser it's free for us, it scales with users automatically (each brings their own CPU), and games never leave the device. The trade-offs: weaker engine than a server could run (lite network, depth 14), speed depends on the user's laptop, and results start in one browser until synced. See `apps/web/src/engine/analyze.ts` and decision D-012.

**Q: Walk me through what happens when a user presses Analyze.**
`GamesPage` calls `analyzeGames()` with the unanalyzed games. It starts one Stockfish Web Worker per core minus one. Each worker loop takes the next game, replays its PGN with chess.js (`pliesFromPgn`), asks the engine for an eval and best move in every position (`Engine.analyze`, UCI over `postMessage`), runs `findMistakes` from core, and saves evals and mistakes in one Dexie transaction. Progress callbacks update React state, and `useLiveQuery` refreshes the tables as rows land.

**Q: Why put the classifier in a shared package?**
It's pure logic with no browser or Node dependencies, so the same code can run in the web app now, in the API if we ever re-check results, and in a React Native app later. It also makes it the easiest part to test: 80+ unit tests run in about a second.

**Q: How does automatic sync avoid sending the same thing twice at once?**
Single flight: `syncNow()` keeps the running promise; a caller that arrives meanwhile waits and then shares one follow-up run. Across tabs, the Web Locks API (`navigator.locks.request('movetrace-sync', ...)`) makes them take turns. And the server is idempotent anyway: attempts have a unique index, reviews upsert.

**Q: How does a weak spot turn into a practice session?**
Each insight carries a `MistakeFilter`. `filterToParams` turns it into a link like `#/puzzles?motif=fork`, the Puzzles page reads it back with `filterFromParams`, and `loadPuzzleQueue` keeps only matching puzzles. The same filter type drives the Mistakes page filters, so it is tested once in core. D-041.

**Q: How is the game review built without analyzing the game again?**
reviewGame in packages/core/src/review.ts reads the stored positions (eval, best move, engine line before each ply). It labels each move with classifyMove, the same rule as the Mistakes page, so the pages agree, and adds inaccuracy (10-point drop), best and only-legal-move. It is a pure function, so it is unit tested without a browser.

## Algorithms and chess logic

**Q: How do you decide a move was a blunder?**
Convert the engine's eval before and after the move to the mover's point of view, turn each into a win percentage with a logistic curve, and measure the drop. 30+ points is a blunder, 20+ a mistake, and going from 70%+ to under 55% is a missed win. Positions already decided (beyond +/-6) are skipped. `packages/core/src/classify.ts`, decisions D-010 and D-011.

**Q: Why win probability instead of centipawns?**
Because the same material loss matters differently depending on the position. Going from +9 to +7 changes almost nothing; going from +0.5 to -1.5 decides the game. The logistic curve is flat at the ends and steep in the middle, so the drop in win chance captures that. `winPercent` in `packages/core/src/eval.ts`.

**Q: How do you detect a fork?**
Replay the mistake, play the opponent's best reply, then check whether the piece that moved attacks two or more of our pieces that are each worth more than it (or the king), using chess.js's `attackers()`. It's a one-move heuristic, not a full tactical proof. `isFork` in `packages/core/src/motifs.ts`.

**Q: How do you build a puzzle list where two puzzles from the same game are at least 10 apart?**
Greedy construction with a look-ahead (`newestFirst` in `packages/core/src/puzzles.ts`; until D-653 the same idea with a random order). At each step, drop puzzles whose game was used in the last 10 picks, then take the one from the newest game. Simple picks can leave several puzzles of one game for the end, so a look-ahead first places any game that needs `(k - 1) * 11 + 1` of the remaining slots. It's the same idea as the "rearrange a string so equal letters are k apart" problem. Tested over 30 seeds with uneven games.

**Q: Explain your spaced repetition scheduler.**
A simplified SM-2 (`packages/core/src/scheduler.ts`). Success: interval goes 1 day, 3 days, then previous x ease, and ease rises 0.1. Failure: back in 1 day, streak reset, ease drops 0.2 (minimum 1.3). Four successes in a row retire the puzzle. It's a pure function that returns a new state, so it's easy to test with fixed timestamps.

**Q: How does deja vu find repeated positions efficiently?**
One pass over all positions with a hash map from key to games (`findRepeated` in `packages/core/src/deja-vu.ts`). A Set per game makes a position count once per game. That's O(total positions) instead of comparing positions pairwise (O(n²)). Keys are the FEN without move counters, or only the pawns for structures, prefixed with the player's color.

**Q: How do you accept alternative puzzle answers?**
`keepsResult` in `packages/core/src/puzzles.ts`: the engine evaluates the player's move. It's accepted if it loses less than 10 points of win chance (`goodAnswer`, D-190). A move that keeps the result (`keepsResult`: same win, draw or loss, less than 20 points) but loses more is "playable": the piece goes back and nothing is counted. The move from the game is always wrong.

**Q: How do multi-move puzzles decide when a move is right?**
The length comes from the engine's stored line (`maxPuzzleMoves`, D-170): to the mate, or to the move that wins material the line never gives back. While the player follows the line, the opponent's replies come from it. At each step the engine's move is accepted at once. Any other move is analyzed at depth 16 and accepted if it loses less than 10 points (`goodAnswer`, D-190), measured against that step's own baseline (D-057). After such a move Stockfish plays the replies. `nextStep` in `apps/web/src/puzzles/puzzles.ts`.

**Q: Users said long puzzles stopped after one move. How did you find the cause?**
I measured before changing the rule: 202 real mistakes, replayed with the old code. 22 of 86 longer puzzles ended after the first move because the position already counted as won, and 39 puzzles ended after one move although their line needed more. So the fix was to read the length from the line, not to raise a limit. D-170.

**Q: How do the deja vu positions feed into training?**
Each mistake has a position key and a pawn-structure key. If either, prefixed with the player's color, is a pattern seen in 3 or more games, `markDejaVu` marks the puzzle. The puzzle then says that you reach this position often, and the Deja vu page can open a practice set for one pattern. Until D-653 those puzzles also came earlier. Now the newest games come first. Decision D-028.

**Q: How do you explain a chess mistake without making things up?**
Everything comes from the engine's line and the board. The analysis keeps Stockfish's principal variation; `explainMistake` plays it with chess.js and measures facts: what the reply captures and whether it was defended, the material swing over the line, whether it ends in mate. If the line wins no material, it says the loss is positional instead of inventing a reason. `packages/core/src/explain.ts`, D-040.

**Q: How do you detect a pin or a skewer reliably?**
Two conditions. Geometry: after the attacker's first move, a bishop, rook or queen sees two victim pieces on one line, smaller in front (pin) or bigger in front (skewer). Proof: later in the engine's line the attacker actually captures the front (pin) or back (skewer) piece, and the line wins 2+ points or mates. Geometry without proof gets no label. `packages/core/src/tactics.ts`.

**Q: Why can a weakness that shows up 75% of the time rank below one at 40%?**
Ranking multiplies the share by the average cost (win chance lost) and by min(1, examples / 15). Three of four is 75% but rests on four mistakes; thirty of seventy-five is 40% and much better evidence. Each line also shows its sample size and a reliability label. `rankScore` in `packages/core/src/insights.ts`.

**Q: How do you decide whether a player is improving?**
From the rating, not from the accuracy (`ratingReport` in packages/core/src/rating-trend.ts, D-390). A rating moves by luck too, so the change is compared with how far a player of constant strength would drift over as many games. More than two of those usual swings is a yes. For the moves, `compare` in trends.ts puts the last games against the ones before, one time control and one engine depth, and needs 3 standard errors for "better".

**Q: Why do you only compare games analyzed at the same depth?**
Accuracy comes from engine evaluations, and a deeper search finds more errors. Mixing depths would change the number without the player changing. `mainDepth` picks the most common depth and the report says how many games it left out.

**Q: How do you decide a move is 'great' or 'brilliant'?**
Both need the second-best move, so the review asks Stockfish for it, but only where the move could get one of these labels (`needsSecond`, D-551). Great: played the best move and the second best is 20+ points of win chance worse. Brilliant: also a piece sacrifice (isSacrifice in packages/core/src/review.ts), 10+ points better than the second best, and not worse afterwards. Recaptures and decided positions never count.

**Q: How do you mark brilliant moves in thousands of games without a long wait?**
Most of the rules need no engine: best move, a piece given up, not decided. About one game in ten has a move that passes them, and only there Stockfish looks for the second-best move (`findBrilliant` in apps/web/src/engine/brilliant.ts, D-645). Games analyzed earlier are looked through in the background with one engine that steps aside for the player.

**Q: Tell me about a wrong result you found by measuring.**
I counted the brilliant moves in 320 games and looked at each one. In 15 of 38 the "sacrificed" piece could not be taken: the code asked which pieces attack the square, not which may legally take there. A king attacks a defended queen but can't take it. Now `isSacrifice` checks legal moves.

**Q: How does the puzzle rating work, and why Glicko-2 instead of Elo?**
packages/core/src/rating.ts implements Glicko-2, as Lichess does. Besides the rating it keeps a rating deviation (how unsure it is) and a volatility. A new player starts at 1500 with RD 350, so early results move the rating a lot; RD shrinks with each result so a settled rating moves slowly. Plain Elo uses one fixed K factor, so it is either too slow for new players or too jumpy for settled ones. Only the first attempt at a puzzle is rated, and a solve with a hint or a retry scores 0.5.

**Q: How are puzzle themes found, for example 'mate in 2'?**
puzzleThemes in packages/core/src/puzzle-themes.ts replays the engine's stored best line with chess.js. If it ends in checkmate after the player's move (an even half-move index), that is mate in (index/2 + 1). Check, capture and promotion come from playing the first move; 'quiet move' is a first move that is none of those and not a mate. Sacrifice reuses isSacrifice from the review code.

**Q: How does the personal opening explorer work?**
openingTree in packages/core/src/opening-insights.ts filters the player's games of one color whose first moves equal the clicked path, then groups them by the next move and tallies wins, draws and losses. The moves come from pgnSans, a small PGN text parser, and only the first 24 plies are kept per game, so it's fast in the browser.

## Database design and SQL

**Q: Walk me through your schema.**
users, sessions, chess_accounts, games, mistakes, tags, mistake_tags, puzzle_reviews, puzzle_attempts (`apps/api/src/db/schema.ts`, SQL in `apps/api/drizzle/0000_initial_schema.sql`). Ownership flows user → chess_accounts → games → mistakes. Tags are many-to-many through `mistake_tags`. puzzle_reviews is the current schedule (one row per user and mistake); puzzle_attempts is the full history. PGNs and evals are not on the server: they're large and can be re-downloaded.

**Q: Which indexes did you add and why?**
Unique (account_id, platform_game_id) on games and (game_id, ply) on mistakes, so re-syncing can't create duplicates and upserts have a target. (user_id, due_at) on puzzle_reviews for "what's due today". position_key and structure_key on mistakes for the deja vu GROUP BY. (user_id, attempted_at) on attempts for history and streaks. Unique (user_id, mistake_id, attempted_at) on attempts so a retried sync doesn't double-count.

**Q: Write the query for positions where a user went wrong in 3 or more games.**
`apps/api/src/routes/stats.ts`: join mistakes → games → chess_accounts, filter `a.user_id = $1`, GROUP BY position_key, HAVING COUNT(DISTINCT game_id) >= 3, ORDER BY count DESC, LIMIT 20. The WHERE on user_id is both the filter and the authorization check.

**Q: Why keep both puzzle_reviews and puzzle_attempts?**
Reviews answer "when is this due"; one row per puzzle, overwritten. Attempts answer "what happened, when"; append-only. Streaks, accuracy over time and later XP or badges need the history. Adding the table later would lose everything before that day.

**Q: How do you test SQL without a database server?**
PGlite, which is real Postgres compiled to WASM. Each test file gets a fresh in-memory database with all migrations applied (`apps/api/test/helpers.ts`). Same SQL features as Neon, no Docker, works in CI. Decision D-020.

**Q: How did you add new tactic tags without breaking existing data?**
Tags are rows in a lookup table, linked to mistakes through `mistake_tags`. Migration 0004 only inserts five new rows with `ON CONFLICT (name) DO NOTHING`. Old rows and old clients are untouched, and an API test checks the seeded list matches `MOTIFS` in core.

**Q: How does import avoid overwriting or duplicating data?**
`applyImport` in apps/web/src/settings/backup.ts. Every table has a natural key (game id, mistake id, puzzle id, setting key; attempts use puzzle id plus time). 'Add' writes only rows whose key is not present; 'replace' overwrites same-key rows after a confirm; attempts are never written twice. `planImport` shows the counts first. Everything happens in one Dexie transaction, so a failure changes nothing.

**Q: Why save the review analysis in its own table?**
It has the second-best moves, which the normal analysis doesn't, and the deep scan. They can always be made again, so the table is a cache: `gameReviews`, not synced and not in backups. Everything else the review shows comes from `analyses` (D-551). `analyzedAt` says which analysis the second-best moves belong to.

**Q: A reanalysis finds fewer mistakes than before. What happens to the old ones on the server, and why not delete them?**
They get `archived_at` set (`apps/api/src/routes/sync.ts`, migration 0005). Deleting would cascade to their puzzle attempts, and attempt history is the user's data. Archived rows are left out of `/sync/state` and the stats SQL, and new attempts on them are refused. The migration only adds nullable columns, so it needs no default and doesn't rewrite old rows (D-060).

## API design

**Q: How do you handle configuration and secrets?**
Environment variables, validated once at startup with a Zod schema in `apps/api/src/config.ts`. If something is missing or invalid, the server refuses to start with a clear error instead of failing later. Real values live in `.env` (git-ignored); only `.env.example` is committed.

**Q: What are your API routes?**
`POST /api/auth/signup|login|logout`, `GET /api/auth/me`, `POST /api/sync/games`, `POST /api/sync/progress`, `GET /api/sync/changes`, `GET /api/stats/repeated-mistakes`, `GET /health`. Status codes: 201 on signup, 400 for invalid bodies with a list of issues, 401 not logged in, 403 bad origin, 409 duplicate email, 429 rate limited, 204 on logout.

**Q: How do you validate input?**
Zod schemas per route (`parseBody` in `apps/api/src/validate.ts`). On failure: 400 with `{ error, issues: [{ path, message }] }`. Limits on every array and string, so one request can't send a million rows.

**Q: How do you make sync safe to retry?**
Every write is an upsert on a unique key, or an insert that ignores duplicates, inside one transaction. So the same request twice leaves the database the same as once (idempotent). The client deletes queue items only after a 200. See `apps/api/src/routes/sync.ts` and `apps/web/src/account/sync.ts`.

**Q: How does the sync API handle a batch where some items can't be saved?**
The client sends its own row id (`clientId`) with each item. The server stores what it can in one transaction and answers `savedIds` and `skippedIds`. The client deletes exactly the saved rows and keeps the rest. Before this fix the client deleted the whole batch even when items were skipped, so progress was lost. `apps/api/src/routes/sync.ts`, `apps/web/src/account/sync.ts` (`sendProgress`), decision D-038.

**Q: Two devices sync the same puzzle's review in the wrong order. Which one wins?**
Neither wins by arriving last, and no clock is asked. Each device names the server revision its review was built on. If that is still the stored one, the change is taken. If not, both practiced it apart, and `mergeReviews` keeps the more careful state (`settleReview` in `apps/api/src/routes/sync.ts`, D-261). The first version compared the devices' clocks, so a phone with a wrong clock could win every time.

**Q: A request succeeded but its answer got lost. The client sends again with the old revision. Is that a conflict?**
It would look like one, so each stored review also remembers which browser wrote it. A browser can always go on from its own version. A merged state has no writer, so a repeat can't undo the merge.

**Q: Draw your sync on the whiteboard.**
Send first, then read. Games go up before progress, because a review needs its mistake on the server. The answer names each saved row, and only those leave the queue. Then the browser asks for everything after its cursor, page by page, and writes rows and cursor in one transaction. docs/learn/118-sync-in-pictures.md has the drawing.

**Q: Why cursor pagination and not page numbers?**
With `OFFSET` the database reads and throws away all earlier rows, and rows move between pages when something is written meanwhile. The cursor says "after revision 812, id x", which an index on `(user_id, revision, id)` finds directly. It also resumes a broken restore (D-260).

**Q: You read "everything after revision 8". How can you miss a 7?**
If two uploads run at once, 8 can be committed before 7. A reader in between sees 8, stores it, and never asks for 7. So each upload first locks the user's row (`nextRevision`), and one user's uploads take turns.

**Q: Your rate limit works on your machine but not on a serverless host. Why?**
The counter lives in the memory of one process, and the host runs several. The login limits count in Postgres with one `INSERT ... ON CONFLICT DO UPDATE ... RETURNING`, so two copies can't both read the old number (`apps/api/src/rate-limit.ts`, D-263).

## Auth and security

**Q: How do you store passwords?**
argon2id via `@node-rs/argon2` (`apps/api/src/auth.ts`). It's deliberately slow and memory-hard, so brute-forcing a stolen hash is expensive. Never the plain password, never a fast hash.

**Q: Sessions or JWT? Why?**
Server-side sessions. The cookie holds a random token; the database holds its SHA-256 hash and expiry. Logout or a password change can kill a session instantly by deleting the row. A JWT stays valid until it expires unless you add a blocklist, which is a session table again. Decision D-019.

**Q: How do you prevent CSRF?**
Three layers. The session cookie is `SameSite=Lax`, so browsers don't send it on cross-site POSTs. An `onRequest` hook rejects POSTs whose Origin isn't ours (`apps/api/src/app.ts`). And routes only accept JSON, which a plain cross-site form can't send.

**Q: How do you prevent users from reading each other's data?**
Every query on user data filters by the session's user id through a join to `chess_accounts.user_id`, for example `resolvePuzzleIds` in `routes/sync.ts`. The test "a user cannot touch another user's puzzles" in `apps/api/test/sync.test.ts` proves it.

**Q: How do you stop people from finding out which emails have accounts?**
Login returns the same 401 message for unknown email and wrong password, and for an unknown email still runs argon2 against a dummy hash so the response time is the same.

**Q: Why does the browser call the API through the web app's own address?**
Different sites would make the session cookie third-party: Safari blocks those, and it would need `SameSite=None`. A Cloudflare Pages Function forwards `/api/*` to the API (on Vercel since D-031), so the cookie is first-party. Decision D-018.

**Q: How does the API stop cross-site request forgery?**
SameSite cookies plus `originVerdict` in `apps/api/src/app.ts`. A request with `Sec-Fetch-Site: cross-site` is refused, an `Origin` must be on the allow list, and a request with neither is refused unless it says same-origin. The first version let a missing Origin through; that failed open, so it was changed to fail closed (D-063, `apps/api/test/csrf.test.ts`).

**Q: Why validate a backup file the user made themselves?**
Because files get edited, cut off or mixed up. `checkBackupTables` in `apps/web/src/settings/backup-schema.ts` checks every row, ids that must agree with each other, and sizes before writing, and the whole import is one transaction, so a bad file changes nothing (D-062).

## Testing

**Q: What did you test first, and why?**
`positionKey` in `packages/core`. It's pure (same input, same output, no I/O), so it's the easiest thing to test well, and the deja vu feature depends on it being exactly right. The tests cover the normal case, same position on different moves, side to move and castling rights mattering, odd whitespace, and invalid input. See `packages/core/test/position-key.test.ts`.

**Q: How do you test code that waits and retries over the network without making tests slow or flaky?**
Dependency injection. `PoliteFetcher` takes `fetchFn`, `sleep` and `now` as options. Tests pass a fake fetch that returns canned responses and a fake clock where `sleep` just moves a counter forward. So "retry after 1 s, then 2 s" is checked exactly and instantly. `packages/core/test/rate-limit.test.ts`.

**Q: Where did your test data come from?**
Real games from the test account, with the opponents' usernames replaced, in `packages/core/test/fixtures/chesscom-month.json`. Real data catches format details (clock comments, result strings) that made-up data would miss.

**Q: How do your API tests talk to a database without a database server?**
PGlite: real Postgres compiled to WebAssembly, running inside the test process. Each test file gets a fresh in-memory database with the real migrations applied (`apps/api/test/helpers.ts`). Requests go in with `app.inject()`, so no port is opened. Because it's real Postgres, a wrong query fails the test, which a mock would never catch. Decision D-020.

**Q: What do your end-to-end tests cover, and how do they stay reliable?**
One long test walks the main flow: import, analyze with real Stockfish, solve a puzzle, sign up, sync (`e2e/train.spec.ts`). Three short ones check that pages open, the support link exists, and a wrong password is refused. Reliability comes from three things: Chess.com is replaced by a saved fixture with `page.route()`, the API starts on an empty in-memory database every run, and assertions retry until true instead of sleeping a fixed time. To solve the puzzle, the test reads the answer from IndexedDB, so it doesn't hard-code a position. Decision D-023.

**Q: How do you test a puzzle answer by clicking a board?**
chessground accepts click-from, click-to. The test takes the board's bounding box, divides it into 8 by 8 squares, flips the coordinates when the board is shown from Black's side, and clicks the centers of the two squares from the UCI move.

**Q: How do you test browser code that uses IndexedDB and fetch?**
`fake-indexeddb` gives Dexie an in-memory IndexedDB in Node, and `vi.stubGlobal('fetch', ...)` swaps in a fake server with the same rules as the real route. So the real `syncNow` runs, and tests check what is left in the queue after partial failures, network errors, duplicates and concurrent calls. `apps/web/test/sync.test.ts`.

**Q: How do you test that a crashed Web Worker doesn't hang the app?**
The engine takes a worker factory, so tests pass a fake worker that answers UCI commands, stays silent, hangs on `go`, or fires `onerror`. With short timeouts the tests check that every promise settles, a new engine is started, and the game is retried or marked failed. `apps/web/test/engine.test.ts`.

**Q: How do you debug a test that fails only in CI?**
Keep a Playwright trace on failure in CI (`trace: 'retain-on-failure'`), upload test-results as an artifact, then read the actions, DOM snapshots and screencast. Here it showed the clicks were in the right place but the page had shifted, which pointed at chessground's cached bounds.

**Q: How do you test the promotion picker end to end?**
e2e/pages.spec.ts writes one mistake straight into IndexedDB whose answer is e7e8n, opens Puzzles, moves the pawn, checks Cancel puts it back, then picks Knight and expects 'Correct.'.

**Q: How do you test something that should only happen once with two tabs open?**
`apps/web/test/puzzles.test.ts` calls `recordAttempt` twice at the same time on the same puzzle against fake-indexeddb and checks that only one attempt is rated as first. It works because all the reads and writes are in one read-write transaction, which IndexedDB runs one at a time (D-059).

**Q: How do you test tactic detection without fooling yourself?**
With curated positive and negative positions (`packages/core/test/tactics-precision.test.ts`). Every engine line in the file is first checked as legal with chess.js. That check found several of my own test positions were illegal, which would have made the tests meaningless.

## Performance

**Q: How do you keep the UI responsive during analysis?**
Stockfish runs in Web Workers, separate threads from the page. The page only sends short text commands and receives short replies, so the main thread is almost idle. Saving uses IndexedDB, which is asynchronous too.

**Q: How did you make 100 games fit in 15 minutes?**
Measured first: depth 14 costs about 200 ms per position on one core. 100 rapid games are about 8,000 positions, so one engine would need about 27 minutes. Games are independent, so a pool of engines (one per core minus one) divides that. The browser benchmark `apps/web/scripts/benchmark.mjs` checks the real number; the result is in docs/progress.md. Later a second idea took 30% off: a quick search for every position, and the full depth only around moves that change the win chance (`scanGame`, D-524).

**Q: How does the import respect Chess.com's rate limits?**
All requests go through one `PoliteFetcher`: a promise-chain queue so only one request is in flight, a minimum gap of 250 ms, and exponential backoff on 429 and 5xx. `packages/core/src/rate-limit.ts`.

**Q: How do you stop a crashed or hung Stockfish worker from freezing the analysis?**
Every wait has a timeout (30 s to start, 60 s per position) and the worker's `onerror` rejects the waiting call. The engine then terminates its worker and rejects all later calls. The pool replaces it and retries the game once; a game that fails twice is marked failed with the reason. Finished games are already saved, so nothing is lost. `apps/web/src/engine/engine.ts`, `analyze.ts`, D-039.

**Q: Why did you draw the charts by hand instead of using a chart library?**
Three line charts. A library like Recharts adds over 100 kB to the bundle. The chart is one component (progress/TrendChart.tsx) that measures its own width, so the text has the same size on a phone, and every number is also in a table.

**Q: How does the live engine keep up when the player steps quickly through moves?**
apps/web/src/engine/live.ts keeps only the newest position wanted. A new request sends UCI `stop` to Stockfish, which answers at once; the loop then searches the newest position. Answers carry their FEN, and the view ignores ones that don't match the board.

**Q: The first game review hung after every move. How did you fix it?**
It asked the live engine for every position as the player stepped. Now, like Chess.com, the whole game is analyzed first (apps/web/src/engine/review.ts) on several workers with a progress bar, saved in IndexedDB, and stepping only reads saved data. The live engine moved to a separate analysis board and redraws at most once per depth and every 250 ms.

**Q: Why parse PGN moves with a regex-based reader instead of chess.js on the Openings page?**
The page reads every imported game. chess.js replays each move and checks legality, which is slow for hundreds of games. pgnSans in packages/core/src/opening.ts only strips headers, comments, variations, move numbers and the result. Chess.com's PGNs are already legal, so nothing is lost. Comments are removed first, so a clock like 0:00:59.9 isn't read as move 59.

**Q: The puzzle page was slow with 2,000 games. How did you find and fix it?**
A scale test (`apps/web/test/scale.test.ts`) timed every loader with 2,000 games and 10,000 mistakes. The queue took 5.5 s because it built a full puzzle (three chess.js replays) for every due mistake and then kept 300. Now it samples by weight first and builds only the picked ones, and `mateLength` is memoized: under 1 s (D-068).

**Q: Do more Stockfish workers help on a 2-core, 4-thread laptop?**
Measured with `apps/web/scripts/engine-bench.mjs`: 1 worker 10 positions/s, 2 about 15.5, 3 about 18.3. The third worker shares a physical core, so it adds less. The default is threads minus one, with a setting to change it (D-070).

## Deployment and DevOps

**Q: What does your CI pipeline do?**
On every push and pull request: install with a frozen lockfile, lint, format check, typecheck, test, build. Any failure stops the job. See `.github/workflows/ci.yml` and docs/learn/03-ci.md.

**Q: Why `--frozen-lockfile` in CI?**
It makes the install fail if `package.json` and `pnpm-lock.yaml` disagree. So CI tests exactly the dependency versions that were committed, not whatever is newest today.

**Q: Why does the web app need special headers (COOP/COEP)?**
Multi-threaded Stockfish uses `SharedArrayBuffer`, which browsers only allow on "cross-origin isolated" pages, to defend against Spectre-style timing attacks. Those two headers turn isolation on. They're set in `apps/web/public/_headers` for Cloudflare Pages and in `apps/web/vite.config.ts` for the dev server.

**Q: How is the app deployed?**
Three free services. Cloudflare Pages serves the static app with COOP/COEP headers and runs a Pages Function that forwards `/api/*` to the API. Vercel runs the Fastify API as one function (D-031; it was Render until Render asked for a card). Its build runs the database migrations as the last step (D-590). Neon hosts Postgres. See `apps/api/vercel.json`, `apps/api/src/vercel.ts`, `apps/web/functions/api/[[path]].ts` and docs/learn/14-deployment.md.

**Q: Your API sits behind a proxy. What broke, and how did you fix it?**
Rate limits are per IP, but behind the Pages proxy every request comes from a Cloudflare address, so all users would share one limit of 10 logins a minute. The proxy now sends the real IP in `x-client-ip` with a shared secret header. The API believes `x-client-ip` only when the secret matches, compared with `timingSafeEqual` so the secret can't be guessed by timing. Plain `X-Forwarded-For` was rejected because anyone calling the API directly can forge it. `clientIp` in `apps/api/src/app.ts`, decision D-024.

**Q: Explain your Dockerfile.**
A shared base copies only the `package.json` files and the lockfile, so Docker can cache the install layers until dependencies change. One stage installs production dependencies, another installs everything and builds with tsup. The final stage copies production `node_modules`, the bundle and the migrations, and runs as the `node` user, not root. CI builds the image and calls `/health` on it. `apps/api/Dockerfile`, decision D-025.

**Q: What happens when you deploy a database change?**
Drizzle generates a numbered SQL file in `apps/api/drizzle`. The last step of the build on Vercel applies the new files (`pnpm db:migrate`), and Drizzle records which ones ran in its own table, so each runs once. If one fails, the build fails and the old version stays live. For a minute the old code runs on the new schema, so migrations only add. Decision D-590, note 117.

**Q: Did you always do it that way?**
No. The API ran them when it started. On Vercel two copies can start at once, and twice the second one failed with "column already exists". First I put a lock around it (D-201). Moving it into the build removed the lock and the wait at the start.

**Q: What are the weak points of free hosting here?**
A Vercel function has cold starts: the first request on a new instance builds the app and connects to the database, a second or two. Neon's free plan has storage and compute limits. The app is designed around that: analysis and puzzles run in the browser and don't need the server, so only login and sync feel the cold start.

## Product and usability

**Q: A user said "I imported my games and nothing happened." How did you fix it?**
The app did what was asked but didn't say what came next. I added a card right after the import with a time estimate and an "Analyze now" button, and made an Overview the home page. It always shows one next step (import, analyze or train) with a button that does it. Then I reviewed every page against Nielsen's 10 heuristics: the analysis status now shows in the header on every page, Back works, errors are in plain words. `apps/web/src/home/NextStep.tsx`, docs/archive/usability-review.md, decision D-034.

**Q: How do you compute a game's accuracy?**
Lichess's published method. Each move's accuracy comes from the drop in the mover's win chance, through an exponential curve Lichess fitted. The game score averages a volatility-weighted mean (moves in sharp positions count more) and a harmonic mean (so one blunder shows). It's computed from the evals already stored, every time the page loads, so old games get it too and nothing goes stale. `packages/core/src/accuracy.ts`, decision D-032.

**Q: Why did you write your own router?**
Eight pages and two URL parameters. A hash router is about 50 lines: parse `location.hash`, listen for `hashchange`, expose it with `useSyncExternalStore`. Hash URLs need no server rewrites on Cloudflare Pages. If the app grew nested layouts or data loading per route, I'd switch to React Router. Decision D-033.

**Q: A user said puzzles "take forever to load". How did you find and fix it?**
I reproduced it with 2,000 games and 3,500 mistakes in a Playwright test and timed each step. The shuffle (at that time `shuffledOrder` in `packages/core/src/puzzles.ts`) recounted puzzles per game inside its loop, so it was cubic and never finished. I made the counts incremental, capped a session at 300 puzzles picked by weight, and cached each game's position keys so deja vu doesn't replay every PGN on each visit; the replay that's left runs in a Web Worker. Load time went from over 2 minutes to under 1 second. A test now guards the shuffle's speed. Decision D-035.

**Q: How does Sign in with Google work, and why not Google's ready-made button?**
Authorization code flow on the server (`apps/api/src/routes/google.ts`). Start sets a random state in a cookie and redirects to Google. The callback checks the state, swaps the code for an ID token directly with Google, checks issuer, audience, expiry and verified email, then logs the user in with our normal session. Google's button loads a script into the page, and our page is cross-origin isolated for Stockfish, which blocks it. Decision D-036.

**Q: A user signs up with email, then later uses Google with the same email. What happens?**
The accounts are linked: we store the Google id on the existing user. That's safe only because Google marks the email as verified; without that check, someone could make a Google account with your email and take over yours. A Google-only user has no password hash, and login with a password checks against a dummy hash, so it fails in the same time as a wrong password.

**Q: How do the deja vu filters stay fast with thousands of games?**
The expensive part, replaying PGNs into positions, happens once and is cached in IndexedDB. The games stay in a worker, which filters them and makes the lists (`dejaVuLines` in apps/web/src/dejavu/dejavu-lists.ts, D-530). Finding repeats is a few passes over the positions with a Map from key to games. The page gets the lists only and never waits with a frozen screen. The phase buttons need four lists at once, so each game's pawn keys and phases are worked out only once, when the data loads. With 4,881 games a filter answers in 0.3 to 0.7 seconds.

**Q: How did you decide which competitor features to copy?**
I listed each feature we have, found which app does it best, and took what was cheap and clearly useful: Lichess Insights-style filters and Chessigma/Aimchess's conversion rate, both computable from data we already store. I left out what needs data we don't have (rating comparisons), or is out of scope (AI explanations). docs/archive/competitor-review.md.

**Q: How do training sessions work without new tables?**
A session is a `MistakeFilter` plus a length, kept in the URL (`#/puzzles?session=time&time=pressure`). Attempts go through the existing `recordAttempt`, so spaced repetition, XP and sync are unchanged. The summary is computed in memory by `summarizeSession`. See packages/core/src/session.ts.

**Q: Where do opening names come from, and why not your own table?**
From the ECOUrl header Chess.com writes in each PGN (`openingFamily` in core). It matches what the player sees on Chess.com and nothing is guessed. Games without a name are left out, and the Openings page says how many.

**Q: How did you make the app work on phones?**
The main menu is a bar at the bottom of the screen, where the thumb is. The board takes the full width, and its buttons come right under it. Tables turn into lists or cards. Buttons are 44px high for a finger (`pointer: coarse`). I checked every page with Playwright screenshots at 390x760, light and dark, and a test looks for sideways scrolling. Before, the menu was hidden behind a button, and the buttons of a puzzle were below the screen (D-472, D-474).

**Q: How is the dark theme built?**
Every color is a CSS variable; `:root[data-theme='dark']` overrides them. theme.ts sets data-theme before React renders, from localStorage, so there is no flash. 'Same as my device' follows prefers-color-scheme live.

**Q: Accuracy fell from 89% to 81% and the app said 'no clear change'. Was it wrong?**
Statistically no: ten games swing a lot, and the test didn't call it. But it read as wrong. Now the page always shows the numbers and the direction first, then says if luck can do that (`NowAndBefore` in progress/PlayTrend.tsx, D-049).

**Q: How do you show "time trouble causes blunders" honestly?**
You don't claim it. The clock report (`packages/core/src/clock-report.ts`) shows errors per 100 of the player's own moves in each clock range, with sample sizes, split by time control, and says that hard positions also eat clock time. Counting only errors ("most blunders were under 10 s") has no denominator and misleads (D-066).

## Gamification

**Q: How did you design the gamification data?**
XP, levels, streaks and achievements are not stored. They're computed by pure functions in `packages/core/src/gamification.ts` from the puzzle attempts log, which already existed and already synced. That gives one source of truth: a rule change re-scores old data correctly, and a new device gets the same XP by pulling the attempts. The only new stored value is the daily goal, a column on `users`. Computing from a few thousand attempts takes under a millisecond. Decision D-029.

**Q: How do you count a daily streak correctly across time zones?**
A day is the user's local calendar day. `dayKey` shifts the timestamp by the browser's offset and reads the UTC date, so tests can pass a fixed offset (Pakistan is -300) and pass on a CI server in UTC. The streak walks back from today, but if today's goal isn't met yet it starts from yesterday, so the streak isn't shown as broken until the day is actually over. Tested in `packages/core/test/gamification.test.ts`.

## Trade-offs

**Q: Why TypeScript 6 when 7 is out?**
typescript-eslint doesn't support 7 yet, and type-aware lint rules were worth more than faster type checks. Decision D-006.

**Q: Why analyze in the browser instead of on a server?**
Engine time is the expensive part. On a server, every user's analysis would cost CPU we'd pay for. In the browser it uses the user's own cores, for free, and keeps working if the connection drops after the page has loaded. The costs: weaker engine settings (lite network, depth 14), slower on old laptops, and the results live in one browser until synced.

**Q: Why server sessions instead of JWT?**
A session row can be deleted, which logs the user out everywhere at once. A JWT stays valid until it expires. For a small app with one API, a database lookup per request is cheap. Decision D-019.

**Q: When do you search more than one line per position?**
Only where the answer needs it, because each extra line costs time. The analysis of all games keeps one line. For a serious mistake it compares four moves, to see if there is a clear answer (D-550). The review asks for the second-best move where "brilliant" or "great" is possible (D-551).

**Q: With only one player, how do you rate a puzzle's difficulty?**
Lichess rates puzzles from thousands of players' results. Movetrace has one player per browser, so estimatePuzzleRating starts from the player's rating in the game the puzzle came from and adjusts for what makes puzzles harder on Lichess: length, quiet moves, sacrifices, subtle tactics up; mate in one and plain captures down. It is an estimate, so the rating code gives puzzles a fixed uncertainty (PUZZLE_RD = 80).

## Bugs worth telling

**Q: Tell me about a bug you found.**
During the 100-game benchmark the live "mistakes found" counter went down (3, then 1). The code was `progress.mistakes += await analyzeGame(...)` inside each of three parallel worker loops. JavaScript reads `progress.mistakes` before the `await`, so each loop added its result to a stale total and overwrote the others. It's a classic lost-update race, the same thing that happens with two database transactions doing read-modify-write. Fix: await first into a local variable, then add (`apps/web/src/engine/analyze.ts`). The saved mistakes were always correct; only the display was wrong.

**Q: Why did the end-to-end test fail after adding the session cards?**
The cards loaded their counts after the page rendered and pushed the board down, then off screen. Playwright clicked where the board had been. The fix was product-level too: the cards render at once with 'Counting...' and sit below the board, so the puzzle stays first and nothing moves.

**Q: Puzzle moves sometimes did nothing on CI but always worked locally. What was it?**
chessground caches the board's screen position and clears it only on scroll or resize. On CI's Linux fonts the header wrapped after the puzzle-count badge loaded, which pushed the board down without a scroll or resize, so clicks mapped to the wrong squares. Found by downloading the Playwright trace: the clicks hit the right pixels but nothing was selected. Fix: Board.tsx clears the cache on every press, in the capture phase. A test that shifts the board 90px failed before and passes after.

**Q: After a release the site 'wasn't loading' for the owner, but worked in a fresh browser. What can cause that?**
A new IndexedDB version (Dexie version 5 added a table). An older tab still open gets a versionchange event and its database closes, so every query in that tab fails; a new tab can also be blocked until the old one lets go. apps/web/src/data/dbstatus.ts now reloads old tabs on versionchange, tells the user when the upgrade is blocked, and shows open errors. An ErrorBoundary per page stops one page's error from blanking the whole app.

**Q: A clock report gave times to the wrong moves. Why, and how did you prove the fix?**
`parseClocks` returned only the clock comments it found. One missing comment made the list one shorter than the moves, and the report read it by ply index, so every later reading sat one move off. `readClocks` (packages/core/src/game.ts) walks the movetext and keeps a slot per move, `null` when the comment is missing, and checks move numbers so it refuses to guess. The report now reads both the move counts and the error clocks from that one list. Tests cover a missing first, middle and last comment, other comment metadata, both colours, and the 0/10/30/60 s edges (D-072).

**Q: How do you keep historical XP stable when the puzzle table keeps changing?**
Every attempt stores the facts its XP needs (kind, length, help, difficulty) when it is saved. Older attempts were stamped while their mistakes still existed, by a Dexie upgrade and before each reanalysis. The server fills only empty columns with `COALESCE`, so a re-sent stamp can't overwrite the first one. I chose to store facts rather than the XP number, because the first-try bonus is decided by order across all devices; a stored number would bake in one device's view (D-074).

**Q: How would you change a rating formula for existing users?**
Migrate once and keep the old value. Movetrace replays each puzzle's first attempt with the new difficulty model when at least 80% of those puzzles are still known; otherwise it keeps the old number with a wide deviation so new results correct it quickly. The result is saved with a `migration` record, so reloads don't recompute it (D-075).

**Q: Your page scrolled sideways although the table was in an overflow box. Why?**
An absolutely positioned screen-reader caption inside the table was placed against an ancestor outside the box, so it stuck out of the page. `position: relative` on the box made the box its containing block. I found it with a script that listed every element past the right edge whose ancestors don't clip it (D-080, learn note 35).

**Q: How do you add a filter that affects many pages without editing every query hook?**
Put the choice in one module that every loader reads (scope.ts), and re-mount the page when it changes by putting it in a React `key`. The trade-off is that the page's own state resets, which is fine for a rare action like switching accounts (D-078).

**Q: Every unit test passed, but spaced repetition didn't work. How?**
The schedule set the right dates and the shuffle was fair. But the queue mixed due reviews with hundreds of new puzzles and picked by severity, so with 541 mistakes only 0.4 of 15 due reviews came up in the next 15 puzzles. I found it by simulating a session. The fix keeps two lists and mixes them (`mixReviewsAndNew`), and the test checks what the player sees: how many reviews are in the first puzzles (D-081). The first mix, 3 reviews to 1 new puzzle, turned out to be too much, so it became 1 to 2 (D-220). Since D-652 that mix is a setting, and new puzzles alone are the default.

**Q: Why refuse a move by rule when you have an engine to judge it?**
The mistake was found at depth 14 and answers were checked at depth 12 then (16 now), and 3 of 88 real mistakes passed the shallower check. The app already knows that move was wrong, so it uses that instead of asking again with less information (D-083).

**Q: What is wrong with "most of your errors happen in the middlegame"?**
It has no denominator and nothing to compare with. A longer phase collects more errors, so we count per 100 moves. But nearly everyone errs most in the middlegame, so we also compare with the opponents in the same games, and speak only when the difference is clear (`weakPhases`, D-191).

**Q: How do you fetch only new data without missing any?**
Keep a high-water mark and move it only when an import finishes. Movetrace saves `importedUntil` per time control. The newest stored game is a bad mark: months arrive newest first, so an import that stops halfway would hide the hole behind it. It also starts a little early and skips known ids, because Chess.com publishes some games late (`importNewest` in importer.ts, D-087).

**Q: How do you log in to another service from an app that can't keep a secret?**
OAuth with PKCE. The browser makes a random verifier, sends only its SHA-256 hash, and shows the verifier when it swaps the code for a token. `state` is checked too, so a forged return link is ignored. Movetrace asks Lichess for no permissions at all (`startLichessLogin` and `finishLichessLogin`, D-101).

**Q: How do you respect an API that allows one request at a time?**
Chain the requests on one promise, drop the ones nobody waits for with an `AbortSignal`, wait 300 ms before asking, and cache answers by address. After a 429 the client sends nothing for a minute (`fetchReference`, D-101).

**Q: A player lost all 4 games in one line and scored 14% in 14 games in another. Which is the bigger problem?**
The second. Four games can be bad luck. Movetrace adds four "usual" games to each line before comparing, then ranks by gap times games (`openingLines`, D-100).

**Q: The review shows the best move for every move. Why does that need no extra engine time?**
The analysis already saved the engine's line from every position, for the labels. The best move is the first move of the line from the position before the one played. `betterMove` in packages/core/src/review-comments.ts decides if there is something to show, and `reviewBoard` puts it on the board (D-555).

**Q: How does the review explain a move without an AI model?**
It makes the move on a board and asks questions with yes or no answers: is a piece attacked now that wasn't before, was this piece in danger, does it take back (`moveFacts` in packages/core/src/move-facts.ts). Then it adds what the engine's numbers show, such as the gap to the second-best move. Each sentence can be checked, and it runs in the browser for free. The cost is that it can't talk about plans.

**Q: Tell me about a bug that your tests didn't catch.**
The app said "3 points of material worse off" for an even trade. The count started after the played move, so the captured piece was missing. A test even had the wrong number in it. I found it by printing the comments of every move in four real games. The fix counts from before the move (`lineBalance` in packages/core/src/balance.ts, D-090).

**Q: The user can skip a question while the engine is still thinking. How do you handle the late answer?**
`useLearn` keeps a counter in a ref. Each new question or answer raises it. When the engine replies, the hook compares the number it started with, and drops the answer if it differs.

**Q: How do you compare a player with others when you have no other users?**
Every analyzed game already has a second player of about the same rating, and the engine scored their moves too. `peerReport` keeps games within 100 rating points and measures both sides with one rule, one engine depth and one time control. The limit is that it covers the people you met, not everyone at your rating, and the page says that (D-111).

**Q: You have 4,000 moves. Why not treat them as 4,000 samples?**
Moves of one game share that game's good or bad day, so they are clustered. `compareRatios` gives each game one number and measures the spread between games. In a test with no real difference, the naive way calls more than half of the results clear; this way under 4% (D-112).

**Q: How do you give a new user a benchmark when your app has no user data?**
From public data, measured with my own tools. I sampled Lichess's CC0 games per rating band and analyzed them with the app's engine, depth and rules (`build-levels.ts`), so only the site and the rating scale differ. The page calls the level approximate and lets the player change it. The averages are a small static file, so it costs nothing to serve (D-151).

**Q: How do you take a random sample from a file too big for memory?**
Reservoir sampling. Keep the first k items; item n then replaces a random kept one with chance k/n. One pass, constant memory, and every item has the same chance (`pick` in build-levels.ts).

**Q: How do you decide which repeated position the player should fix first?**
By cost, not by count. Every slip in a position (10 or more points of win chance) is added up, so a small error made ten times can beat one blunder. `findSpots` in packages/core/src/spots.ts does it in one pass over all positions (D-130).

**Q: Many of those positions come from the same games. How do you remove near-duplicates without comparing every pair?**
`mergeLines` keeps a map from game id to the lines already listed. For a new position it counts how many of its games each line shares, and merges when more than half of all their games are shared. The work grows with the games in each position, not with the number of pairs (D-131).

**Q: How do you know a mistake is fixed?**
Only later games count: three right moves in a row after the last slip. A drill right after seeing the answer proves little (D-133). That is also why a drill asks for each move only once (D-640).

## What would you do differently

**Q: If you started again, what would you change?**

- **Multi-move puzzles from the start.** The MVP's puzzles were one move deep. Plan v2 added lines of up to 3 moves (D-027); designing the puzzle page as a state machine from day one would have made that change smaller.
- **One baseline per puzzle step from the start.** The first multi-move puzzles compared every move with the first position's eval, which misjudged later moves (fixed in D-057).
- **Sync full games, compressed.** Only mistakes and progress sync now, so on a new device deja vu needs a re-import. Storing PGNs compressed on the server would fix that at small cost.
- **Engine settings per device.** Depth and worker count are fixed. Measuring the device for a few seconds first and picking depth from that would keep slow laptops under the time limit.
- **E2E tests earlier.** The stale-server bug and the proxy rate-limit problem were both "between the parts" issues. Writing the end-to-end test at the start of Phase C would have found them sooner.

**Q: How would this scale to many users?**
The heavy part already scales, since each user brings their own CPU. The API mostly does batched upserts. Next steps would be: a paid always-on API instance with two copies behind a load balancer, a shared store for rate limits (Redis) because in-memory limits are per instance, migrations as a release step, and indexes checked with `EXPLAIN ANALYZE` on real data sizes.

**Q: How do you keep the board centered and as big as possible on every screen?**
One component, `BoardStage`, places the parts in a CSS grid with two equal outer columns. `Board.tsx` measures the height left in the window, and the CSS takes the smaller of that and the free width. The panels use `contain: size`, so their content can't push the row taller. An end-to-end test measures the board's center and size (`e2e/layout.spec.ts`).

**Q: How do you know an automatic explanation is right?**
We compare the line after the played move with the better line and name a loss only when the better move avoids it (`explainMistake` in `packages/core/src/explain.ts`). We read the output for 243 errors in real games and compared the material claims with a deeper engine search: 35 of 36 agreed. When the lines show no reason, the text says so.

**Q: How do you handle an engine answer that arrives too late?**
`usePlayOut` keeps a counter in a ref. Every move, take back or stop raises it. When an answer arrives, it is used only if the counter still has the value it had when the question was sent.

**Q: How did you check that your puzzles judge moves fairly?**
With a stronger judge. We took 437 other moves from 158 real puzzles and had the full Stockfish score them at depth 18. The old rule accepted 27 moves that lose 20 points or more, the new one accepts 1 (D-190). It is one player's games, so it is evidence, not proof for everyone.

**Q: A user has your site open while you deploy. What happens?**
The next page they open may need a file that no longer exists. `update.ts` catches the failed load and reloads once. A time in `sessionStorage` prevents a loop, and it never reloads while games are being analyzed (D-195).

**Q: A page took 3.7 seconds to load. How did you find out why?**
By profiling, not guessing. The header's level chip replayed every puzzle to learn its length. The answer was already saved with each attempt, so the lookup is now only for old attempts (D-193).

**Q: What should happen to sessions when a password changes?**
All others must end, because the old password may have leaked. `deleteOtherSessions` in `apps/api/src/auth.ts` keeps only the current one (D-197). That works because sessions are rows in the database. With plain JWTs you would need a block list.

**Q: How do you find out that something broke for a user?**
Errors go to Sentry from the browser and the API (`errors.ts` in both, D-200). Expected problems, like a lost connection, are filtered out, and the same error counts once an hour.

**Q: How do you keep personal data out of error reports?**
With a list of allowed fields, not of forbidden ones: `cleanEvent` builds a new report, so a new field in the library can't leak. The message is free text, so `redact` removes emails, names, links and positions. Tests send a real failed query with an email in it and check the outgoing bytes.

**Q: Your API runs migrations when it starts. What if two copies start together?**
That happened twice after deploys, and one user request got an error each time. First they took turns with a lock in Postgres, `pg_advisory_xact_lock` (D-201). It belonged to a transaction, because Neon's connection pooler may change the connection between transactions. Later the migrations moved into the build, where there is only one, and the lock went away (D-590).

**Q: How do you keep the design the same on 12 pages without a component library?**
With named values and shared classes. Colors, corners and the font are CSS variables at the top of `styles.css`, and the dark theme only changes the variables. Tabs, tables and panels each have one class that every page uses (D-210). A library would save time on complex widgets, but we have few of them, and it would add code and its own look.

**Q: You host the font yourself. Why not Google Fonts?**
Three reasons. The visitor's address doesn't go to another company. Our COEP header, which Stockfish's threads need, blocks files from other sites unless they allow it. And every computer gets the same font, so the layout is the same on my laptop and on the test machine.

**Q: A user said "I keep getting the same puzzles". How did you find the cause?**
I followed one puzzle through the code: what makes it due, what orders the queue, and what happens on a miss or a skip. There was no single bug. A miss was due again after 10 minutes, due puzzles went first, a skip was not saved, and one position from two games was two puzzles. Each rule looked fine alone. Together they repeated. The tests now check what the player sees: a missed puzzle is not in the queue for the next 12 hours (D-220).

**Q: The auto-next timer calls a function from an old render. Why is that a problem, and what did you do?**
A React function remembers the values from the render that made it. After 1.5 seconds the queue may have changed, because the next puzzle gets its engine line in the background. `useAutoNext` keeps the newest function in a ref and the timer calls that one.

## Deja vu, round two

**Q: How do you find "the same mistake" when no two positions are equal?**
Group slips by color and move first, so only small groups are compared. Inside a group, count the squares where two boards differ (`squaresApart` in `packages/core/src/same-mistake.ts`) and stop as soon as there are too many: more than 4, or more than 8 when the engine answers both moves the same way. The slip with the most neighbors becomes the center of a group, then the same with what is left.

**Q: Isn't comparing every pair slow?**
It is quadratic, but only inside one move and color, and most comparisons stop after a few squares. For 1,345 real games it takes about a tenth of a second. If it became a problem I would split the groups by move number first.

**Q: What did testing with real data change?**
My made-up test games repeated exactly, so the first version looked good. Real games almost never repeat exactly after move 8. The code was correct and still missed most of what it was built for. Tests check the rule; only real data checks if it is the right rule.

## Checking the analysis

**Q: How do you know that your mistake detection is right?**
I let a stronger engine judge a sample, per playing level and time control (`apps/web/scripts/check-accuracy.ts`, D-240). Precision comes from the moves the app flagged. Recall comes from the moves it did not flag, scaled up, because most moves are fine and I can't judge them all. Where the two engines disagree, the judge looks again with three times more work.

**Q: Your Deja vu feature had tests, and they passed. What was wrong with it?**
The tests checked that the rule was coded correctly, not that the rule was true. With an engine I asked the real question: is this the same mistake for the same reason? At 7 or 8 different squares the answer was mostly no. And in more than half of the nearby positions the usual move was fine, so "you played it right" meant nothing. The rule now asks for evidence (D-241).

**Q: Why compare chess moves by squares and not by their notation?**
The notation depends on the other pieces. "Nbd2" becomes "Nd2" when the second knight is gone, and "Nd2" from f3 is another move than "Nd2" from b1. From-square and to-square have no such problem (`readMove`, D-242).

## One recommendation

**Q: How does the app decide what a player should work on?**
It gives every candidate a price in the same unit, game points per 20 games, and takes the highest (`pickPriority` in `packages/core/src/priority.ts`). Candidates are weaknesses against the opponents and mistakes repeated in one position. If nothing is clear, it says so and offers the daily puzzles.

**Q: Why compare with opponents and not with a fixed number?**
A fixed number needs a big sample for each rating and time control. The opponents are already in the data, have about the same rating, and were measured by the same engine. The weak point is that they are about as good as you, so real gaps are small and need many games to show.

**Q: How do you know that a gap is not chance?**
I compute the standard error per game, not per move, because errors in one game are connected. A gap must be bigger than 2.5 standard errors (`isClear` in `chess-insights.ts`). There are 14 comparisons at once, so a false one is still possible.

**Q: Does practice work?**
The app can't prove it, and it doesn't claim to. It compares later games in positions that were practiced with positions that were not. Players choose what they practice, so it is not an experiment. A real proof would need random groups.

**Q: What did you do about the slow first calculation?**
Three things. The work runs in slices of 30 ms so the page stays usable. The result is saved in IndexedDB with the time of the analysis, so it is done once and again only after a new analysis. And the home page waits at most 2.5 seconds before it shows the daily puzzle instead.

## Identity and stale data

**Q: What was wrong with using the game's id as the primary key?**
The game was unique, but the row was not about the game. It was one player's side of it: their color, result and mistakes. A second player overwrote the first. The key has to name what the row is about (`otherViewId` in `packages/core/src/chesscom.ts`, D-272).

**Q: Why didn't you add the account to every id?**
Every puzzle, review and attempt contains the game id, in the browser and in Postgres. Renaming all of them is a risk for every user, to fix a case few users have. Only the second player's row gets a new kind of id.

**Q: How does the server handle an old analysis that arrives late?**
It compares the time of the analysis, refuses the older one, and returns the newer set in the same answer (`/api/sync/games`, D-273). The test sends both in both orders and expects the same end state.

**Q: Reviews use revisions, analyses use a time. Why not the same?**
Two reviews can be merged, so it matters if two devices worked without knowing of each other. Two analyses can't be merged; one replaces the other. "Which is newer?" is the only question, and a time answers it.

**Q: How did you repair data that was already wrong?**
In the background after the start, in groups of 200 games, each group in one transaction. It moves rows and deletes nothing the player did. If it fails, the app still works and it tries again at the next start (`settleOldGames`).

**Q: Why did a strong engine call a drawn game winning?**
It only got the position, and a position has no history. Now it gets the moves since the last capture or pawn move (`positionHistories`, D-274). The final position still needs a rule of our own, because an engine always assumes that play goes on.

**Q: You changed the analysis. Do all users have to analyze their games again?**
No. The change matters only in games that come back to a position, about 1 in 13. The app finds them from saved position keys and offers a new analysis for those (`recheck` in `stats.ts`).

## Loading and speed

**Q: Why put libraries in a separate file?**
The file name contains a hash of the content, so browsers keep it until it changes. Our code changes often, React does not. Together they would both be downloaded after each update (`vite.config.ts`, D-276).

**Q: A reviewer showed you a slow function. Why didn't you make it faster?**
I measured it where the app uses it. The ordering function (then `shuffledOrder`) is slow for 10,000 items, but the app never gives it more than 300. Faster code would have been harder to read and nobody would notice (D-277).

**Q: Why store a line of moves as text and not in its own table?**
It is always read and written as a whole, with its mistake. Nobody asks the database for "all lines with Nf3 in third place". A table would add a join and many small rows for nothing (`best_line`, D-278).

**Q: How did you change the navigation without breaking links?**
The groups exist only in the menu (`GROUPS` in `nav.ts`). The address still names only the page. A test goes through every old address and checks the page it opens (`nav.test.ts`, D-279).

## Offline

**Q: How does the app open without internet?**
A service worker saves all files of a version after the first visit. When the request for the page fails, it answers with the saved one (`sw.ts`, D-280). The data was in IndexedDB already.

**Q: Service workers are known for showing old versions. How do you avoid that?**
The page and its files are saved as one set, and only a complete set is used, so versions never mix. The app starts from the newest set. The browser asks for a new `/sw.js` at every start. When a new version is here, the header offers it, and a reload asks the site first (`sw.ts`, `new-version.ts`, D-622).

**Q: Before December 30 the page came from the site first. Why did you change that?**
It was the safe choice, and I had no numbers. Then I measured a start with 300 ms of delay: 1.8 seconds until the first text, and 5 on a connection that doesn't answer. Every other file was on the device already. Starting from the saved set takes 0.3 seconds on any connection. The danger, an old version that stays, is covered by the offer in the header.

**Q: What if a deploy happens while the files are being saved?**
`addAll` saves all files or none. After that I check that the page names only files from this version. If not, the set is deleted and the browser tries again later.

**Q: What bug did the browser test find that unit tests did not?**
The saved script was not found. Our test server sends `Vary: Origin`, and a script tag sends an Origin header that our download didn't. The cache treated them as different. `ignoreVary` fixes it, and it is safe here because the files are the same for everyone.

**Q: The home page was slow with thousands of games. How did you find out why?**
I filled a browser with 2,300 real games, slowed the page down three times and recorded a profile. Reading all analyses held up the first screen. Naming tactics took most of the rest. So I fixed those two and measured again: 3.0 to 0.6 seconds for the top of the page (D-320 to D-322).

**Q: What do you have to watch out for when you move work to a Web Worker?**
It can't see the page or localStorage, results are copied, and it can fail to start. So the account is sent along, a test checks that every result can be copied, and there is a fallback that runs the same code on the page (`heavy.ts`).

**Q: You show a saved result first. How do you know it is still right?**
A stamp of cheap counts says whether anything changed. It can miss rare cases, so the result is always worked out again and replaced (`saved-plan.ts`).

**Q: Some page loads hung and you could not reproduce it. What did you do?**
I said so, and handled the symptom: a time limit, a message with a reload button, and a report with the page's name for the next time (D-324).

## Lichess puzzles

**Q: You use a data set with 6 million rows. Where does it live?**
Nowhere at runtime. A script picks 20,665 rows and writes static files by theme and level (`build-lichess-puzzles.ts`, D-300). The data is read-only and the same for everyone, so a database would only add cost and a point of failure.

**Q: How does the script read a file of over a gigabyte?**
As a stream, line by line. For each of the 140 files it keeps at most a few thousand candidates, so memory stays small. It takes about 30 seconds.

**Q: How do you choose the difficulty?**
Every puzzle has a rating from real tries on Lichess. The player has a Glicko-2 rating on the same scale. After each puzzle the rating is updated, and the next puzzle is picked 100 points below it. A test simulates 30 players who start 400 points wrong and checks that after 30 puzzles the level is right within 80 points on average.

**Q: Why don't these puzzles give XP?**
XP steers what people do. The app should steer to their own mistakes (D-301).

## Settings and accounts

**Q: Someone logs in to a second account in the same browser. What can go wrong with a sync queue?**
A row leaves the queue when the server has it. So after the first account synced, the queue is empty, and the app told the second account "Everything is synced" while it had nothing. Now the browser remembers whose data it holds and asks if it belongs in the new account too (`loggedInAs` in `sync.ts`, D-344).

**Q: A button says "Clear this browser". What has to happen, and in which order?**
Log out on the server first, then delete. The session cookie is httpOnly, so the page can't delete it, and with a living session the next visit brings everything back. If logging out fails, nothing is deleted and the page says so (`clearBrowser`, D-345).

**Q: How do you show the difference between offline and logged out?**
They are two states in one type, `unreachable` and `out` (`login.ts`). Only a 401 means logged out. A failed request says nothing about the login, so the page doesn't show a login form then.

**Q: Where do you save a user's settings?**
Where they are needed. Board colors are in localStorage, because it can be read before the first paint. The daily goal is also on the server, because the streak depends on it on every device. The look of the board isn't synced on purpose: a phone and a laptop may differ (D-341).

**Q: Deleting 3,000 games took over 2 seconds. What did you do?**
I measured it on a real Postgres. Deleting a mistake makes the database look for reviews and attempts that point to it, and there was no index on that column, so it read the whole table each time. Two indexes brought it from 2.2 to 0.13 seconds (migration `0010`).

**Q: How can you delete someone's puzzles and keep their streak?**
The streak is counted from the attempts, so those stay. On the server an attempt needs its mistake and its game. Those few rows are kept and marked as removed, and everything else is deleted (D-342).

**Q: Tell me about a bug you found in your own new code.**
The page should say "Your login has ended". A script that took pictures of every state found that the text never showed. Two checks ran shortly after each other, and the second one wiped the message of the first. I fixed the order, made the message stay, and added the case to the unit test and the browser test.

**Q: A user says that the stats of two accounts get mixed up. How did you look into it?**
I first checked where they mix. The stored games were fine, each one had its account. The filter existed too, but its default was "all accounts" and no page said so. So the fix was mostly the default: show one account, switch to the one you import, and say whose numbers these are (`scope.ts`, D-360).

**Q: You add a field that only the server knows. How do browsers with older data get it?**
They read everything once more, after the normal sync. A flag is saved only when the server really sent the field, so it also works while the old server is still running (`pullChanges`, D-361).

## The deep scan

**Q: How did you choose the depth of the deep scan?**
I measured it. 216 moves had a verdict from a stronger engine. I ran the app's engine to depth 20 and noted its answer at 14, 16, 18 and 20 on the way. Depth 18 found 92% of the real mistakes, against 81% for the normal scan. Depth 20 cost twice as much and found no more (`depthReport` in `check-accuracy.ts`, D-370).

**Q: The deep scan is more accurate. Why don't your stats use it?**
Stats compare games. If some games were scanned deeper, they would show more mistakes just because we looked harder. So it changes only the review of that game (D-372).

**Q: How do you keep a long job running when the user leaves the page?**
Its state is in a module, not in a component (`engine/deep.ts`). Components read it with `useSyncExternalStore`. Leaving a page removes the component, and the job goes on.

## Playing a line on the board

**Q: What state does "play the line yourself" need?**
The line, and how many of its moves are on the board. The position, whose turn it is and whether it is finished are all computed from that (`useLineWalk.ts`). Less state means fewer ways to be wrong.

**Q: A new text box broke a keyboard shortcut. How?**
On the puzzle page N opens the next puzzle once this one is over. Now there is a move box at that point, and "Nf3" starts with N. The key handler skips events from that box, and a browser test types moves there (`feedback.spec.ts`).

## Drawing on the board

**Q: chessground has fixed keys for the arrow colors. How did you change them without changing the library?**
On a press, our own listener runs first (capture phase) and asks for the next frame. chessground then starts the arrow, and also waits for the next frame to paint it. Callbacks for one frame run in the order they were asked for, so ours sets the color just before the arrow is painted (`startDrawing` in `Board.tsx`).

**Q: What could make a drawn arrow disappear while the position stays the same?**
React runs the effect again when any prop changes, for example the app's own arrows. The effect gives chessground the position, and chessground then drops what the player drew, even if the position is the same. So the board remembers which position it shows, and hands the drawings back until that changes.

**Q: How do you know your tests work?**
I took the fix out and ran them. The test "drawings stay after a flip" still passed: it looked in the moment before the board was redrawn, when the circle was still there. Now it waits first, and it fails without the fix. "Something is still there" needs a wait. "Something has appeared" doesn't, because the test tool waits for that by itself.

## Measuring progress

**Q: Why did you replace accuracy with the rating?**
I measured how well each one can answer. In rapid, 100 rating points are worth half a point of accuracy, but the accuracy of one game swings by five points. So 20 games against 20 only notice a jump of about 680 rating points. The rating uses every game and already knows how strong the opponents were (docs/archive/progress-review.md).

**Q: Your formula says how much of a rating change is luck. How did you check it?**
With real games. Over 20 games nobody's strength changes much, so the changes there should be as wide as the formula says. I cut rating histories from Lichess into 142,857 pieces of 20 games, and the real spread was 0.99 times the formula. Over 200 games it was 1.23 times, because by then some players really have changed.

**Q: The test needs 3 standard errors. Why not the usual 2?**
The page makes about ten comparisons at once. With 2, one of them would look clear all the time. I put the games of real players in random order, where nothing can have changed, and counted. With 2.5 standard errors 12 to 15 of 100 views still said "clearly", with 3 it was 3 to 5.

**Q: You found that your own test data was wrong. What happened?**
The real swing looked 1.2 times as large as my formula, so I added a factor of 1.2 and a story for it (good days and bad days). Then I saw ratings that jumped back and forth between two levels. Lichess of 2013 kept two ratings under one name. When I followed one rating at a time, the factor was 0.99, and I deleted mine. If a formula needs a correction, look at the data first.

**Q: Why do the choices on the Progress page live in the address?**
Then the back button, a reload, a bookmark and the other views all know them, and there is one source of truth. With `useState` the time control was lost as soon as you switched the view (`ProgressPage.tsx`).

**Q: How can a click on "Last 50" answer at once?**
The worker works out all ranges for all time controls in one go (`loadPlayChanges`). Reading the games is the slow part, and comparing them five times costs little.

**Q: A user reviewed a game, but the list said "Not analyzed yet". What was wrong?**
Two features did the same engine work and saved it in two tables, and the list read only one. The fix lets the review fill the other table too, through the same function the normal analysis uses (`saveAnalysis` in `apps/web/src/engine/analyze.ts`), so both ways save the same things in one transaction.

**Q: Tell me about a race condition you fixed.**
On the puzzle page the engine answers after a moment. If the user changed the puzzle order in that time, the old answer put its position on the new puzzle. I gave every puzzle on the board a number in a ref (`turn` in `PuzzlesPage.tsx`). After each `await` the code compares it, and an answer for an old number is dropped.

**Q: Why a ref and not state for that?**
The function that waits keeps the state from when it was made, so it would compare the old value with itself. A ref is one object that all versions of the function share.

**Q: Your app told players that they got worse, and it was wrong. Why?**
It compared older games with newer ones, and the newer ones could be faster games. I simulated a player who never changes: rapid first and bullet after gave a false "worse" in 27% of the tries, rapid against rapid in 0.3%. Now both halves come from one time control (`trendClass` in `packages/core/src/insights.ts`).

**Q: How do you know that a new test is worth something?**
I run it against the old code, and it must fail there. One of mine passed: a pawn in my test position blocked the move, so the bug could not happen. After I fixed the position it failed 4 times out of 4 on the old code.

**Q: You limit logins per IP address. Is that enough?**
No. An attacker can use thousands of addresses. So wrong passwords are also counted per account: 10 in 15 minutes, for unknown emails too, or the limit would show which ones exist. The count goes up before the password is checked, so guesses at the same moment can't slip through (`passwordGuesses` in `apps/api/src/rate-limit.ts`). The price: someone can lock a password login for 15 minutes on purpose.

**Q: What can go wrong when you link a Google login to an existing account?**
The account may have been made by someone else with your email, because sign-up doesn't confirm it. If the old password stayed, that person would share your account. Google has checked the email, so the first Google login removes the password and ends all sessions, in one transaction (`routes/google.ts`).

**Q: React escapes text. Why also a Content-Security-Policy?**
For the day something slips through, like a bad link or a hacked library. The browser then refuses scripts that are not ours and requests to places we don't use. The browser tests run with the same headers as the live site, so a policy that is too strict fails there first.

**Q: Is your app secure?**
I can say what I tested: `attacks.test.ts` has the attacks and they fail. I can't say it is impossible to hack. Open points are that sign-up shows if an email has an account, and that my own logins at the hosts must be protected with two steps.

## Polish and speed, December 24

**Q: A page had to build 300 items before it showed the first one. How did you fix it?**
The queue now holds only what sorting needs, and each row has a function that builds its puzzle. It runs when the puzzle comes on the board, and the next one is prepared meanwhile. From the home page it took 2.8 seconds until you could move, now 0.6 (`loadPuzzleQueue` in `puzzle-queue.ts`, D-470).

**Q: Why don't you use `React.lazy`?**
I did. Then I timed every item of the menu twice, and every first visit took a bit over 300 ms, whatever the page. A number that is the same everywhere is not work, it is a timer. React keeps a "Loading..." of `Suspense` on the screen for at least 300 ms, against flicker. My files are there after 10 ms, so I load them with 20 lines of my own, and all of them ahead, when the browser has nothing to do. A first visit now takes 5 to 30 ms (`ui/loadable.tsx`, D-481).

**Q: The most important thing on your home page takes seconds to work out. What do you show meanwhile?**
The answer of the last visit, if it can still be right. After a solved puzzle it can, after a finished drill it can't, and then I show the next puzzle. The worker finds the new answer. If it is a different one and comes after 4 seconds, it waits behind a link, because a button must not change while someone moves the mouse to it (`savedPlan`, `useSteadyAdvice`, D-471).

**Q: How do you make sure that "twice as fast" is true?**
I measure the old and the new build on the same data, with the same steps, several times. My first numbers came from two different test browsers. One had saved less of its work, so the old version looked worse than it was. I measured again and corrected the notes.

**Q: How does Back find the old place in a single-page app?**
Every step in the history gets an id in `history.state`. The scroll position and the number of open rows are kept under that id. When you come back, the page scrolls there, and again each time it grows, because its data comes later. If you scroll yourself, it stops (`visits.ts`, D-473).

**Q: Why links in the menu and not buttons?**
A link has an address. Middle click, "open in a new tab", the long press on a phone and the screen reader's list of links all work without any code.

**Q: How do you stop a page from jumping?**
Things that change get a fixed place with a fixed size. On every board page the verdict is at the top of the panel and the buttons at its foot, and only the text between them scrolls (`BoardStage`, `BoardStatus`, D-474).

**Q: How did you find problems that no test had found?**
I used the app as four different players, one of them brand new. The empty pages said the same thing in eight ways, and some had no way on. Developers always have data, so nobody had looked. Then I compared pictures of every page before and after.

**Q: A sync fails. What happens?**
The rows stay in the queue, the page says what is wrong, and the next try is planned: 30 seconds, then twice as long each time, up to 10 minutes. The plan is made where the failure is handled, so it doesn't matter who started the sync (`retryLater` in `sync.ts`, D-480). Before, only the automatic sync tried again, but the page promised it for "Sync now" too.

**Q: Your app is a single-page app. How does Google find it?**
It finds the home page and four plain HTML pages. The app's own pages are behind a `#`, which Google ignores, and that is fine: they show a player's own games and are empty for everyone else. The public text is in static HTML in `apps/web/public`, which every crawler can read without running code (D-490).

**Q: Why not server-side rendering?**
The server doesn't have the data. Games live in the visitor's browser (IndexedDB). SSR would send an empty page with more work. Four static files do the job.

**Q: How do you keep the SEO from breaking?**
`apps/web/test/seo.test.ts` reads every public page. Each needs its own title and description, the right canonical address, a line in the sitemap, and links that lead somewhere.

**Q: How do you know that your tactic labels are right?**
We checked them on real games. In 439 mistakes of two public players, 23 of the 74 "hanging piece" labels were even trades. The rule now subtracts what the move itself took (`isHangingPiece` in `motifs.ts`, D-500), and all 23 are gone while no other label changed. Each rule has tests for a position where it applies and for one that only looks similar (`tactics-precision.test.ts`).

**Q: You change a rule. What happens to the data that users have already saved?**
A one-time upgrade of the browser's database runs the same function on each saved mistake (`db.version(10)` in `db.ts`). It needs no engine, because the engine's lines are saved too. Changed games go into the sync queue. Values that are only a cache carry the number of their rules, and an old number means "work it out again".

**Q: The home page and the Games page both show accuracy and blunders. How do you keep them the same?**
Both call `listStats` in `apps/web/src/progress/stats.ts` (D-510). The home page gives it all rows, the Games page only the rows that fit the filters. There is one place that decides what counts as analyzed and how a number is rounded.

**Q: How do you find the move where a won game got away?**
The engine's score for every position is saved. `slippedWin` in `conversion.ts` looks for the last time you stepped below a win chance of 80%. The last time, because in some games the advantage goes back and forth, and the last chance decided the game. From there it takes your first move that left less than 70%. My first version stopped at the 80% line. On real games that was the wrong move in 18 of 99 cases: a step from 81% to 78%, right before the real mistake.

**Q: A feature needs hours of computing before it is useful. What did you do?**
I asked which part of the work the feature really needs. Deja vu needs scores only for positions that come back. In one player's 874 games that is 1,346 positions out of 64,286, so the answer is there in minutes and not in hours (`openRepeats` in `repeat-check.ts`, D-520). The full analysis still exists for everything else.

**Q: How do you know that the short way gives the same answers?**
I compared it with the full analysis on 2,169 moves of two public players. The verdict was the same for 99.9% of them. The depth is the same. Small differences come from the engine's memory: in a full analysis it still knows the positions it searched just before.

**Q: Your app works in two tabs. How do you stop both from doing the same long job?**
With the Web Locks API. The check of repeated positions runs inside `navigator.locks.request('movetrace-repeat-check', ...)`, so the second tab waits. When it gets the lock, it asks again what is left, and usually that is nothing (`repeat-run.ts`). Getting new games at the start asks with `ifAvailable` instead: if another tab has the lock, this one does nothing (`import-on-open.ts`, D-527). The browser gives a lock back when a tab closes or crashes. A flag in localStorage would stay there after a crash.

**Q: "Went wrong in 4 of 203 games" was correct. Why did you change it?**
It was correct and misleading. In 195 of those games the mistake wasn't possible, or nobody had checked. A rate needs the right group to divide by: only the games where it could have gone wrong. Now it says 4 of 6 (D-521).

**Q: Two pages showed the same thing with different numbers. How did you fix it?**
I let both ask one function. The Openings page had its own rule for a repeated mistake, and Deja vu another one. Now `openingMistakes` starts from Deja vu's `findSpots` and adds only what Deja vu leaves out on purpose (D-523). A test checks that the shared entries are equal, not just similar.

**Q: You made the analysis 30% faster. How do you know that it didn't get worse?**
I ran both versions on the same 93 games and looked only at the mistakes where they disagree, 23 of them. A much deeper search judged those: 7 of the 11 that the new version dropped were real, and 11 of the 12 that it added. I also ran the old version against itself, and 5 of 30 mistakes changed. Without that number, 23 would have looked like a lot (`scanGame` in `packages/core/src/scan-game.ts`, D-524).

**Q: How do you test code that needs a chess engine?**
The part that decides doesn't talk to the engine. `scanGame` gets a function that answers "position 12 at depth 14", and the tests pass one with made-up scores. One more test runs the real `Engine` class with a fake worker that speaks the same text commands. Only the browser tests start Stockfish.

**Q: How did you decide which feature to build next?**
I measured what costs the players points. In the games of two public players, winning games that were not won cost 2.4 and 4.0 points for every 20 games. The advice that the home page gave was worth 0.06 and 0.13. So "Win it back" came first (D-525). Before that I would have guessed openings or tactics.

**Q: In "Win it back", how does the app know that a move keeps the win?**
Stockfish searches the position after the move once, to depth 16. That one search answers three questions: the player's win chance, Stockfish's own reply, and the move it expects from the player next, which is the hint. From 70% on the move holds (`holdWin` in `win-back.ts`). A draw by stalemate or repetition has an exact answer, so chess.js decides that and not the engine.

**Q: Why does a mistake not end the round?**
Because the data said that nearly everyone makes one. In real games the two players stayed above 70% for 10 moves in only 40% and 31% of the cases. If a slip ended the round, most rounds would end in failure, and people stop doing exercises like that. So the piece goes back, you look for a better move, and the game comes up again another day.

**Q: Where do you save the results, and what are the limits of that?**
In one row of the settings table, keyed by game (`winBacks` in `slipped-wins.ts`). It is a small list, it is always read as a whole, and backups already carry settings. The write runs in a transaction, because two tabs could overwrite each other. Since D-629 the list also goes to the account, where it is one row of JSON.

**Q: How do you decide which new puzzle comes next?**
The newest analyzed game comes first, and in one game the most expensive mistake (`newestFirst` in `packages/core/src/puzzles.ts`, D-653). Two puzzles of one game stay 10 apart. Before, it was chance with weights: newer and worse mistakes were more likely. That was fair, but the user wanted to train last night's games tonight, and an order that he can predict is easier to trust.

**Q: How do you pick 300 out of 3,000 items by weight without a slow loop?**
Each item gets the key `log(random) / weight`, and the 300 largest keys win. That is the method of Efraimidis and Spirakis. It needs one pass and one sort. The usual formula is `random ^ (1 / weight)`. For tiny weights that number is too small for a computer and becomes 0, so I take the logarithm, which keeps the same order (`sampleWeighted`).

**Q: All your tests passed and the page was still annoying. How did you notice?**
I wrote down what the headline said on every frame while new games came in. The right button was there after 0.2 seconds and a progress bar took its place after 0.6. In the end the page was right again, and a test only looks at the end. Now a browser test collects every headline it sees, and there may be only one (`e2e/win.spec.ts`, D-528).

**Q: A tab stays open overnight. Why did it still show yesterday's numbers?**
The numbers come from live queries, which run again when the data changes. Midnight changes no data. When the player comes back after an hour or more, I give the page a new `key`, and React builds it again (`useReturns` in `opening.ts`).

**Q: The user closes the tab in the middle of a long job. How does it go on later?**
I don't save where it was. The app knows what should be there (the games of the last import) and what is there (their analyses), and does the difference at the next opening. That also works after a crash, when there was no time to save anything.

**Q: All tests passed, and then real data broke the page. What was missing?**
Size. The tests use a few games, and Haseeb has 4,881. I imported all of them into a test browser and let it list every long task. Deja vu froze for 1.5 seconds, and one mistake was counted in many entries. Now a test builds a list where the counting would go wrong, and I keep a filled browser profile to measure with (D-529, D-530).

**Q: How do you keep pages quick while a long job writes to the database every few seconds?**
Three rules. Read only what is new: an index on the time of each analysis says which ones (`analysisTimes`, D-532). Let a report rest ten times as long as it took, so it never uses more than a tenth of the time (`restTime`, D-533). And never cancel a report because new data came in. Deja vu did that, and with a new game every two seconds it never finished.

**Q: Why ten times as long as it took, and not a fixed pause?**
Because the report takes 20 milliseconds for one player and 6 seconds for another. A fixed pause is wrong for one of them. The measured time also covers slow computers, without asking which one it is.

**Q: What does an index cost?**
Space, and a bit of time at every write. Building it once took about half a second with 2,000 analyses. It pays off because the times can be read without the rows. One analysis is 20 KB and its time is a number. Without the index the browser would have to load 40 MB to find the one new row.

**Q: Clicking an entry made the list jump to the top. Why?**
The component had `key={spot.key}`. For React another key is another component, so it removed the old one and built a new one, and the list inside started at the top. I took the key away and let the component notice by itself that it shows another entry (`SpotView.tsx`, D-531). Saving and restoring the scroll position would have hidden the cause.

**Q: Stockfish says a move costs 14 points, but the player scores better with it. Who is right?**
Both. Stockfish expects the best answer, and opponents at 1650 often miss it. The page shows both numbers and says that the results don't show the mistake so far (`resultsNote`, D-534). It needs 20 games with each move, because a score from five games is mostly luck.

## Bots and AI attack tools

**Q: Your API has a public address at Vercel. How do you keep people from skipping Cloudflare?**
The Pages Function adds a secret header, and the API answers 403 without it (`fromProxy` in `app.ts`, D-540). The comparison uses `timingSafeEqual`, so the time of the answer tells nothing about the secret.

**Q: Why check the login in `onRequest` and not in `preHandler`?**
Fastify reads and parses the body between the two. With `preHandler`, a stranger could make the server read 2 MB before it said 401.

**Q: How do you check a password against leaks without giving it away?**
I send 5 characters of its SHA-1 and get all leaked hashes that start with them (`leaked.ts`, D-542). If the service is down, the password is allowed. The other limits still hold, and their outage must not be mine.

**Q: A bot uses a thousand addresses. What do limits per address help?**
Little. So there are limits per account and for the whole site too (`limits.ts`, D-541). The price is that a bot can use up the sign-ups of an hour. Log-ins and Google still work then.

**Q: A user's session cookie is stolen. What can the thief do?**
Read and change that user's training data until the session ends. They can't delete the account or change the password, because both need proof (`isOwner`, D-543).

**Q: How do you know that a new route is protected?**
`bots.test.ts` lists all routes from Fastify itself and calls each one without a login. A new route that forgets `requireUser` fails the test.

**Q: How do you decide which mistakes become puzzles?**
A puzzle needs a clear answer. The engine compares the four best moves, and if all four are about equally good, the mistake is no puzzle (`packages/core/src/good-moves.ts`, D-550). In a sample of 115 real mistakes that was 4 in 10. The limit is the same one that judges answers, so the title "Find the only good move" is never wrong about what is accepted.

**Q: Two pages showed different numbers for the same move. How did you fix it?**
They came from two scans. I didn't try to make the scans equal. I removed one. The review reads the saved analysis, or makes it with the same function (`loadReview` in `apps/web/src/engine/review.ts`, D-551). The review also opens faster, because it doesn't repeat the work.

**Q: You added a field to saved data. What about the old rows?**
`goodMoves` is optional. A row without it counts as clear, so nothing disappears. A background check fills it in, newest games first, and waits while the engine is needed elsewhere (`engine/puzzle-check.ts`). No database version and no API change were needed.

**Q: Why do your tactic functions return objects and not true or false?**
The caller needs the evidence to explain it: which piece, which squares (`TacticProof`, D-552). True or false can always be made from the evidence, but not the other way round.

## The demo and the menu

**Q: Your best feature needs a hundred games. How do you show it to someone who has none?**
With 150 games of a real player that are already analyzed. The engine ran once, when I made the file, and the browser only reads the result (`loadDemo` in `demo.ts`, D-570). The visitor is in Deja vu after a few seconds.

**Q: Why does the file hold engine numbers and not the finished mistakes?**
The engine is the slow part, and its numbers don't change when our rules change. Mistakes, tactics and position keys come from our own code and take milliseconds a game. If I shipped them, every change of a rule would leave the demo wrong. `readAnalysis` is the same function that a normal analysis uses.

**Q: How did you make the games anonymous?**
Names, links and dates are replaced, and the ratings and moves stay. Someone could still search for the moves in the public database, so I don't call it impossible to find out. The data is CC0, and nothing private is in it. A test checks that no name got through (`demo.test.ts`).

**Q: Someone tries the demo and then signs up. What happens to the demo games?**
They stay in that browser. `dropDemo` removes them from the queue before each sync (D-571). It sits at the one door to the server, so new code that queues something can't forget it.

**Q: You made the menu shorter. What did you give up?**
One click for people who use Openings or Progress every day. Everyone else sees four pages and not ten. The addresses are the same, so old links and bookmarks work (D-572).

## Structure of the web app

**Q: You had a component with 26 states. What did you do?**
I split it by kind of work. A pure reducer has the rules, a hook has the engine and the database, and the component draws (`apps/web/src/puzzles`, D-553). The best result was not fewer lines. A new puzzle now starts from one function, so nothing of the old one can stay.

**Q: How do you handle an answer that comes too late?**
Each puzzle on the board has a number, `turn`. The hook remembers it before it asks the engine, and compares it afterwards. If it is different, the answer is thrown away (`usePuzzleRun.ts`, D-440).

**Q: Why folders by feature and not by type?**
With `components` and `pages`, one change touched three folders. Now a feature is in one place (D-554). Shared code has its own folders, so the rule is simple: if only one feature uses it, it lives there.

**Q: How did you move 176 files without breaking the app?**
With a script that rewrote every import and every path in the notes. Then the type check found what was wrong, and the unit and browser tests ran on the result. No code changed except the imports.

## Movetrace as an app

**Q: How did you make an app for PC and mobile without writing one?**
The site can be installed (D-600). A manifest gives the name, icons and first page. A service worker makes it open offline. The browser does the rest. There is one codebase, and an update reaches every device at once.

**Q: When would you build a native app instead?**
When I need something the browser can't do, or when people look for the app in a store. I could then wrap the same site for Google Play. The price is a build to sign and test for each platform.

**Q: An installed app can stay open for days. How does it get updates?**
It asks for `/sw.js` when the player comes back, at most once an hour. That file lists all files of the newest version. If the page's own script is not in it, the header shows "Update ready" (`install/new-version.ts`, D-602). It doesn't reload by itself, because that could cut off a puzzle.

**Q: Why does the app start empty on an iPhone?**
Safari gives an installed site its own storage. Our games live in IndexedDB, so they don't come along. The page says so before you install, and offers a backup file or a new import.

**Q: What happened to an analysis when the phone was locked?**
The phone froze the page. When it woke up, my timeout saw that a minute had passed and killed a healthy engine. Now the timeout counts steps of an interval. A frozen page gets one step when it wakes up, not sixty minutes (`engine.ts`, D-610).

**Q: And if the phone throws the page away?**
The list of games is in localStorage with the start time. The next visit takes the games without a newer analysis. It gives up after two visits in which no game got done, so a game that crashes the page can't do so forever (`unfinished.ts`, D-611).

## Engine results on every device

**Q: What exactly do you sync, and why not the whole game?**
The mistakes, the progress, and the engine's score and line for each position (D-612). The moves come from Chess.com, which has them for free. So we store less about a person, and 5,000 games need 7 MB.

**Q: Why one packed value and not a table of positions?**
I always read a whole game, never one position. As rows it would be 400,000 for one active player. The price is that SQL can't look inside.

**Q: Why does the server do the packing?**
It has to check the input first. If a browser sent packed bytes, the server would have to unpack something a stranger made, and a small file can unpack to gigabytes. Now it reads normal JSON, checks every move with Zod, and packs its own output (`apps/api/src/analyses.ts`).

**Q: Two things arrive in one sync, mistakes and results. What can go wrong?**
An upload can land between the two reads. A device with the new results would then skip the mistakes that belong to them, as "not newer". So the server reads the list of results first and sends it after the last mistake, and the device ignores results from another moment than the list says.

## Sharing a game to the app

**Q: How can a website appear in a phone's share list?**
Its manifest has a `share_target` with an address and names for the title, text and link. After installing, the system opens that address with the shared text (D-613). Safari and Firefox don't support it, so the same function also has a field to paste a link.

**Q: The shared text comes from another app. What do you do to be safe?**
I take only digits out of it with a regular expression and look that number up. If nothing is found, React shows the text as text, cut to 300 characters. The service worker leaves it out of the request, so the server never sees it (`shared.ts`, `sw.ts`).

## A daily reminder

**Q: Why do you need a server to remind someone? The app is on the phone.**
A closed web page runs no code, and browsers have no alarm for websites. So a server has to send the message at the right time, and the service worker shows it (`reminders.ts`, `sw.ts`, D-615).

**Q: Can Google read the reminder?**
No. The browser gives me its public key. I lock the text with a secret that only this browser can work out too (RFC 8291, `encrypt` in `push.ts`). Google sees when a message goes to which address, and how long it is.

**Q: You wrote the encryption yourself. Isn't that dangerous?**
I didn't invent any. AES, the key exchange and the signature come from Node's `crypto`. I only put them together in the order the standard gives. The standard has a full example with keys and result, and a test compares every byte.

**Q: The timer can start your job twice. How do you avoid two messages?**
I write "sent today" before I send. The `UPDATE` only matches if the old value is still there, so only one of the two runs changes the row. The price: if the server dies between the two steps, that day has no reminder. That is better than two.

**Q: The browser gives you an address and your server calls it. What can go wrong?**
Someone could give me an address inside the cloud network, and my server would call it for them (SSRF). So I accept only https addresses at the four browser makers, and I don't follow redirects (`isPushAddress`).

**Q: How do you know what time it is for the player?**
The browser sends the name of its time zone, like "Asia/Karachi". The server works out the local hour each time. A fixed "+5" would be wrong after a clock change.

**Q: Why does the server say the same number of puzzles as the app?**
Both call the same functions from `packages/core`. One input was missing on the server, the number of good moves, so I made it sync first (D-614).

## Improving what is there, December 30

**Q: You were asked to improve the app without new features. How did you find out what to improve?**
I used it like a player, with 4,887 real games, on a laptop and on a phone's screen in both directions, and wrote down every time I had to wait, press twice or scroll past something. Then I measured each of these, ranked them by how often a player meets them, and fixed the top ones. The list with all numbers is in `docs/archive/site-and-app-review.md`.

**Q: Your sums were already in a worker. Why was Deja vu still slow?**
A worker keeps the page usable, but it isn't faster. An app that was closed has to read all games again. Now the last answer is saved, the page shows it at once, and the worker's new answer replaces it (`answers.ts`, D-620). With 4,887 games, on a computer slowed down to half its speed, 8.1 seconds became 0.8.

**Q: What can go wrong when you show an old answer?**
It can have the form of an older version of the code, be about yesterday, or about another account. All three are checked before it is used. And the page must not jump when the new one comes, so the open entry stays open.

**Q: One key press did nothing, the second one worked. What was it?**
Two listeners on `window` heard the same press. The first one changed React's state. After a key press React draws right away, between the two listeners, and an effect's clean-up took the second one away. So it was never called. I put the listener up once and let it read the newest function from a ref (`useNextKey`, D-626). A test presses N once while the countdown runs.

**Q: How do you support the Back button of a phone in a web app?**
With `CloseWatcher`. While a menu or a question is open, the browser gives Back to it. The old way is an extra entry in the history, but then Forward opens the menu again (`useBackCloses`, D-624).

**Q: How does the layout know that a phone is on its side?**
It doesn't ask for that. It asks if the window is low: `(min-width: 40rem) and (max-height: 30rem)`. That also helps a small window on a laptop, and leaves a tablet alone (`board-stage.css`, D-625).

**Q: The list page was slow although it showed only 40 rows. Why?**
It worked out things for all 4,887 games before it drew the first. Now each row does its own work, and React draws 40 rows first and the rest later with `useDeferredValue`. On a slow phone the first row comes after 0.6 seconds and not after 1.1, and on the next visit after 0.13 (D-628).

**Q: How do you check that a sentence about a chess move is true?**
I let another library decide. python-chess looked at 1,490 moves from real mistakes and said where a checkmate is threatened or stopped. My code said the same in all 60 cases, and in no other (D-627).

**Q: Name something you measured and then did not build.**
Drawing only the visible rows while scrolling. After D-628 the page stands still for at most 0.15 seconds, and such a list breaks the browser's own search in the page.

## The same progress on every device

**Q: Two devices change the same thing while they are offline. How do you put it together?**
It depends on the data. Attempts are a log, so I keep both. A drill is a state, so I wrote a rule for each field whose outcome doesn't depend on the order and doesn't change when it is applied twice: the bigger number, the later date. Textbooks call that a CRDT. A device can send late or twice, and no device has to be the right one (`mergeResults`, D-629).

**Q: How do you test such a rule?**
With 2,000 random sets of three. The test checks that A with B is the same as B with A, that it doesn't matter which two come first, and that adding A again changes nothing (`results.test.ts`). With hand-made examples I would only check the cases I thought of.

**Q: Why is there JSON in one of your tables? Isn't that against normalization?**
Normalization helps when you ask for single values or change them. Nobody asks the database about one drill. The list is read and written as a whole and has a limit, so one row per player and kind is enough. The attempts have real columns, because the reminder counts them with SQL. The price: one new drill rewrites the list. For the longest list allowed that takes about 26 ms.

**Q: Two uploads arrive at the same moment. What stops one from deleting the other's result?**
Read, merge, write is a race. This is the "lost update" from the databases course. The transaction first locks the player's row with `SELECT ... FOR NO KEY UPDATE`. The second upload waits, and then reads what the first one wrote. I sent 40 at once to a real Postgres, and all 40 were there.

**Q: You add a route and the app that uses it in one release. What if they don't go live together?**
Then each has to work with the old version of the other. The app asks for the new data with `results=1`, and an old server ignores that. If the answer has no `results`, the app keeps its changes in the queue and sends them after a later sync. An old app never asks, so a new server doesn't confuse it.

**Q: A user logs in on a second device. What did you check?**
The whole way, as that user, on the size of a phone. Each part had its tests, but together they had two gaps. The app greeted a player of many weeks like a stranger, because it only asked if there are games. And the phone searched 6,446 positions again that the laptop knew already. Now the first page leads to the login, one press gets the games, and the answers come with the sync (D-630, D-631).

**Q: You store engine answers in rows of 1,000. Why not one row per position?**
A table should fit the questions you ask it. Nobody asks for one position. A device asks "what came after the last thing I have?". So a row is one upload, packed, and its revision is its number. A new device reads 6,446 answers in two requests, 720 KB together. As single rows each would need its key of 60 letters, and the index would hold the same keys once more.

**Q: What does your server do when a player's storage is full?**
It depends on what is lost. Puzzles and attempts can't be found again, so there the player gets an error. Engine answers are a shortcut, so the server leaves them out without a word, and the device works them out itself (`roomFor` in `limits.ts`).

## Making a slow thing fast

**Q: Tell me about a performance problem you solved.**
After the first import the app plays through every game once to get its positions. With 4,887 games that took 33 seconds. I measured three ways to call chess.js, and all took the same time, so the library itself was the cost: to understand "Nf3" it lists all legal moves, plays each one and writes down its name. A played game has only legal moves, so I only need to know which knight can reach f3. I look back from f3. That takes 3 microseconds a move and not 100. The page now needs 5 seconds, and reading the games is 2 of them (`quick-keys.ts`, D-632).

**Q: You replaced a trusted library with your own code. How do you know it is right?**
By asking the library. Both read all 4,889 real games and 2,713 random ones, and all 830,000 keys were the same. Every test run compares 30 random games again and checks that castling, promotions and pawns that can be taken in passing came up. And my code doesn't guess: if a move doesn't fit exactly one piece, chess.js reads that game.

**Q: What was the hardest detail?**
Two knights can reach e2, and the text only says "Ne2". One of them is pinned to its king, so only the other one may move. If you forget that, you see two knights and either give up or pick the wrong one. The same goes for a pawn that seems to be able to take in passing but is pinned.

**Q: Why not just use more workers?**
Four workers do the same work at the same time. On a phone that means heat and an empty battery, and the four share the memory. First do less, then do it side by side.

## Fast answers on a phone

**Q: A user says the app is slow on their phone, and it is fast on your laptop. What do you do?**
I make my computer like the phone first. I gave the browser a third of every core and filled it with 4,800 games. Then a puzzle move took up to 8 seconds, and I could look for the cause. The engine for the puzzle was fine. Six other engines were searching in the background at the same time, started by a page the player had left (D-633).

**Q: How do the background engines step aside?**
They ask before each search whether the player waits for something or touched the page a moment ago. If that happens during a search, they get "stop", throw the half answer away and search again later. The engine remembers most of it, so the second time is quick (`inTurn` in `engine.ts`, `player-first.ts`).

**Q: Why throw the half answer away?**
The rest of the app expects every score at depth 14. A score from depth 9 would look the same in the database and could call a good move a mistake.

**Q: You search before the player has moved. What if the guess is wrong?**
Then that search stops and the real one starts. The answers are kept by position, so a right guess is found and a wrong one is only wasted work. The hard part was a guess that is still running when the player makes exactly that move: the real question has to join it and not start again (`checkPosition` in `check-engine.ts`).

**Q: You end some searches early. How do you know the result is the same?**
I had 531 moves with verdicts from an earlier accuracy check. I ran the rule on all of them: not one verdict changed when a move already loses more than 30 points at depth 12. Depth 12 for everything would have changed 59 (D-634).

## Playing both sides in the review

**Q: You let the user play the opponent's moves too. How much new engine work is that?**
None. To judge a move, the engine searches the position after it. That gives the opponent's best move and their win chance, which is all that is needed to judge the opponent's next move (`otherSide` in `playout.ts`, D-650).

**Q: What if the user flips the switch while the engine is still searching?**
The code reads the switch when the answer arrives, not when the search starts. Each turn then stores whether it is open, so later changes of the switch can't confuse whose turn it is.

## New puzzles and the offline app

**Q: Your app worked in flight mode, and a user still said it is stuck without internet. What was it?**
A connection that is on but carries nothing. In flight mode a request fails at once and the service worker takes the saved copy. On dead Wi-Fi the request just waits. The engine's file was still asked from the site first, so no move could be judged. I found it with a small server that accepts requests and never answers. Now every file of the installed version comes from the saved copy (`sw.ts`, D-651).

**Q: Cache first is risky, because users can be stuck on old files. Why not here?**
Every version has its own cache with a complete list of files. The worker looks for a new version in the background, saves all of it, and then offers it. So a page always gets files of one version.

**Q: Spaced repetition needs repeats, and the user hates repeats. What did you do?**
I separated them. The normal queue has only new puzzles, and the due ones are in a session with its own name. So a repeat is something you choose and not something that happens to you. Whoever likes the mix can turn it on (D-652).

**Q: How do you know that two puzzles are "the same"?**
First by the position key. That missed puzzles from the same opening with one pawn moved. So now also: same side, same best move, and at most 4 squares different (`distinctPuzzles` in `scheduler.ts`, D-654). It is a rule about the board, so the same idea on another board is still a new puzzle.

## What Deja vu shows first

**Q: Your ranking was correct, and the user still found it childish. Why?**
It added up the loss over all games. The first moves come up in every game, so small slips there won. I measured it: 47 of 49 repeated mistakes were in the first 8 moves, while most mistakes happen later. The sum was right but answered the wrong question. Now `weightOf` ranks by the loss each time, with limits on how much repetition counts.

**Q: Why not simply hide the early moves?**
Then the list would be nearly empty, because positions rarely repeat after move 8. Later mistakes needed another meaning of "the same", so `sameKind` groups them by tactic.
