# Progress, December 15 to 31, 2026

> The diary of the first 65 pull requests, as it was written. All of it is live. Where things stand now is in [progress.md](../progress.md).

## Where we are

**Live at https://movetrace-54w.pages.dev** (API on Vercel, D-031). Everything up to PR 51 is live since Dec 25. Plan v2 and plan v3 (docs/archive/plan-v3.md) are done. A test with Haseeb's own 4,881 games came after that. What it found is fixed and waits for his go, see the end of this file. The Dec 17 audit is live (see below). On Dec 16 Haseeb tested the live app and asked for a usability pass; that is done too (see below and docs/archive/usability-review.md).

## Phase gates

| Phase | Gate                                         | Result                                                                                              |
| ----- | -------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| A     | Monorepo, CI green, empty web app deployable | Passed Dec 15. CI green; build output has COOP/COEP `_headers`. Live deploy waits for Phase D.      |
| B     | 100 rapid games analyzed in under 15 minutes | Passed Dec 16: 12.6 minutes, 4-core laptop, 3 workers, depth 14 (`apps/web/scripts/benchmark.mjs`). |
| C     | MVP feature complete                         | Passed Dec 16. Checklist below.                                                                     |
| D     | Public demo                                  | Passed Dec 16: the site and the API are live, on Cloudflare Pages and Vercel.                       |
| E     | Sharper training works, with tests           | Passed Dec 16: multi-move puzzles, deja vu puzzles and practice, weak-spot insights.                |
| F     | Gamification correct and visible             | Passed Dec 16: XP, levels, goal, streak, 13 achievements, Progress page.                            |
| G     | Synced, tested, documented                   | Passed Dec 16: attempts and goal sync; learn notes 15 and 16; D-026 to D-030.                       |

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

## Plan v2: done

Haseeb asked on Dec 16 for a stronger core feature and gamification, with "go with the recommended option" and no questions. The plan is docs/archive/plan-v2.md, the choices are D-026 to D-030.

- E: multi-move puzzles (up to 3 moves, engine replies), deja vu puzzles with double weight and a Practice button, weak-spot insights on the Mistakes page.
- F: XP, levels, daily goal, local-time streak, 13 achievements, Progress page, header chip, +XP after each puzzle. All derived from the attempts log.
- G: `/api/sync/state` returns attempts and settings; `PUT /api/settings` (migration 0002 adds `users.daily_goal`).
- Tests: 135 core, 28 API, 4 end-to-end.

## Usability pass (Dec 16)

Haseeb's report: nothing happened after import; Games showed "analyzed" instead of accuracy; stats and weak spots belonged at the top. All fixed, plus a review against Nielsen's 10 heuristics:

- Overview home page with one next step, stat tiles, weak spots, latest games.
- After import: a next-step card with "Analyze now".
- Game accuracy (Lichess's method, D-032) with blunders and errors per game, linked to that game's mistakes.
- Hash routing (D-033): Back, refresh and bookmarks work.
- Analysis runs across pages and shows in the header (D-034).
- Plain import errors, form validation, Show the answer and Skip on puzzles, N for next, SAN moves, mm:ss clocks, a board preview on the Mistakes page.
- Learn note 17, decisions D-032 to D-034, docs/archive/usability-review.md.

## Fast puzzles, Settings, Google (Dec 16)

Haseeb's second round of feedback:

- Puzzles took forever with 2,154 games. Fixed (D-035): the shuffle was cubic, a session now loads at most 300 puzzles, and game positions are cached. Under 1 second with 2,000 games.
- The Account page is now Settings, with password change, engine count, clear this browser and delete account.
- Sign in with Google (D-036). Live and tested on Dec 16: Google Cloud project "Movetrace" (under the university account), client "Movetrace web", app published (In production). Vercel has GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI. An extra, unused secret named `movetrace_googlelogin` can be deleted in Vercel.
- Learn note 18.

## Competitor review and deja vu filters (Dec 16)

- docs/archive/competitor-review.md: each feature against the apps Haseeb listed, and what to take.
- Deja vu filters and sorting, and a "Converted" tile (D-037), learn note 19.
- Privacy page at /privacy.html (Google needs one).
- Next recommended: one-click "import new games", a clock report, an opening report, drilling a deja vu pattern as a set.

## Improvement brief (Dec 16, evening)

Haseeb's brief "Product Improvement & Engineering Upgrade" in four phases. He allowed pushing to GitHub after tests pass, one phase at a time.

### Phase 1: reliability (done)

- Sync data loss fixed (D-038): the client deleted whole batches even when the server skipped items. Now the server returns `savedIds`/`skippedIds`, skipped rows stay, their game is queued and retried, the newest review wins, duplicates are sent once.
- Automatic sync: debounced 8 s after a change, on reconnect, on tab hide, when leaving Puzzles; single flight plus a Web Lock across tabs; backoff on errors; header chip and Settings details (pending, last sync, error). Manual Sync now stays.
- Stockfish reliability (D-039): timeouts on start and per position, worker error handlers, replace and retry once, per-game failure reasons on the Games page, Stop ends at once. The puzzle checker recovers too.
- Engine lines: the analysis now keeps the principal variation (8 moves); new mistakes store the best line and the refutation.
- Web unit tests (new): 20 tests with fake-indexeddb and a fake worker. API: 4 new sync tests.
- Docs: README and others said Render; they now say Vercel. Learn note 20.

### Phase 2: learning experience (done)

- Mistake explanations from the engine line and the board (D-040): what the reply takes, whether it was defended, material over the line, mate, what the better move does. Positional losses are called positional, not guessed.
- Replay on the Mistakes page: your move plus the punishment, or the better line; step with buttons, arrow keys or the move list.
- Five new tactics (pin, skewer, discovered attack, removing the defender, deflection), named only when the line proves them. Checked by hand on the e2e games: the skewers and the fork found were real. Migration 0004 seeds the tags.
- Old mistakes get their lines on demand (one Stockfish run when opened).
- Filters on the Mistakes page and "Practice these"; weak spots with sample sizes, cost, reliability and a practice button each (D-041).
- Tests: core 192 (tactics, explain, filters, insights), API 51, web 20, e2e extended to the Mistakes page.

### Phase 3: long-term improvement (done)

- "Are you improving?" on Progress and one line on the Overview (D-042): last 10 vs previous 10 per time control, same engine depth only, verdict only beyond twice the standard error, sample sizes shown, two SVG charts, tactic trends.
- Openings page (D-043): games, W/D/L, score, accuracy, errors, top missed tactics per opening and color; links to its mistakes, puzzles and deja vu.
- Deja vu: "reached in N games, mistakes in M", the same wrong move found again, "Practice this position/structure"; opens filtered by opening from the Openings page.
- Training sessions (D-044): six sessions with counts, at most 15 puzzles, summary and next suggestion. Spaced repetition unchanged.
- Not done: opening trends over time and per-pattern progress over time (the sample per opening or pattern is usually too small for an honest trend).
- Tests: core 206 (trends, opening report, sessions, pattern mistakes, new filter fields); e2e covers the trend card, Openings and a session summary.

### Phase 4: polish (done)

- Menu button on narrow screens, skip link, scoped table headers, keyboard-reachable deja vu rows, scrolling tables, 44 px touch targets (D-047).
- Dark theme through CSS variables, per-device choice in Settings (D-046).
- Backup export/import with validation, a preview of what changes, and no silent overwrites (D-045). Settings explains what syncs and what stays local.
- Accuracy honesty: the engine and depth are named on the Games table and the trend card.
- Bug found by CI and fixed: board clicks missed after the layout shifted (chessground's cached bounds). Reproduced with a Playwright test first.
- Tests: web 31 (11 backup tests), e2e 5 (backup round trip and dark theme added).

### After the brief (Dec 16)

- Promotion picker: the player chooses the piece; underpromotion puzzles are checked (D-048).
- "Are you improving?" always shows the change and its direction, then how sure it is (D-049).
- Live engine with an eval bar and the best line on the mistake replay and Deja vu boards (D-050).
- Game review page: every move of both players labeled, accuracy, eval graph, key moments, explanations (D-051).
- Review rebuilt like Chess.com's flow: whole game analyzed first with a progress bar, summary then moves, large board, brilliant and great moves from MultiPV 2, separate analysis board (D-052).
- Review laid out like a game report: big centered board with player strips, panel with counts and badges, big Next and step buttons (D-053).
- No more endless loading after an update or a page error; logo in the header and as the favicon (D-054).
- Puzzles: 24 themes with a Theme menu, longer puzzles, a hint, one retry, and a Glicko-2 puzzle rating from 1500 (D-055, learn note 27). Next: sync the puzzle rating to the account.
- Games list shows opening and moves; Openings page has highlights, performance rating, first-error move, variations and a personal opening explorer (D-056, learn note 28).

## Deep audit and hardening (Dec 17)

Haseeb's brief "Deep Engineering Audit, Correctness Hardening and Learning Upgrade", with "go with the recommended options". Work was done on the branch `claude/project-thread-07l9xk`, then merged into main and deployed on Dec 17 after Haseeb said yes. CI passed (check, e2e, docker). Production secrets were not touched.

Phase A, correctness (D-057 to D-062):

- Each puzzle step is judged against its own position's eval; one length rule everywhere; mate puzzles no longer stop early.
- Puzzle rating starts from the player's game rating; puzzle difficulty is on the same scale.
- A puzzle attempt is one transaction: no half-saved attempts, no double-rated first attempts across tabs.
- Reanalysis archives dropped mistakes on the server (migration 0005: `mistakes.archived_at`, `puzzle_attempts.moves`, both nullable, applied automatically on API start). History is kept; attempts on archived puzzles are refused.
- Backups are version 2 with strict row checks; version 1 still imports.
- Deja vu cache follows a generation counter, so it is never stale.

Phase B, precision and recovery (D-061, D-063 to D-065): tactic labels need the engine line as proof (curated test positions), explanations separate facts from patterns, the review and deja vu workers recover from crashes and hangs, the CSRF check fails closed.

Phase C, insight (D-066, D-067): the clock report and "Are old weaknesses coming back?".

Phase D (D-068 to D-070): lazy-loaded pages (main bundle 578 to 440 kB), paged Games and Mistakes lists, puzzle queue under 1 s with 2,000 games, engine benchmark on Haseeb's ThinkPad T470 with an i5-7200U (1/2/3 workers: about 10, 15.5 and 18.3 positions/s; the docs first said i5-7300U, corrected in D-076), honest offline copy instead of a service worker.

Tests: core 305, web 81 (scale test included), API 63, e2e 6 (run with `PW_CHANNEL=msedge pnpm e2e` on this laptop, because Playwright's own Chromium is not downloaded here).

The migration runs by itself when a new API instance starts.

## Data integrity pass (Dec 17, second brief)

Haseeb's brief "Final Correctness Audit and Data Integrity Pass", done one issue at a time on the branch `claude/data-integrity-pass`. Each bug was reproduced with a failing test first. Nothing was deployed and no production setting was touched.

- Backup replace kept old analysis and mistakes next to a new PGN. Now a game's analysis and mistakes are replaced as a unit; "add" skips a changed game's derived rows; attempts stay; a review goes only if its puzzle id now means another position; the server is told to archive the old mistakes (D-071).
- Clock report: readings could shift onto the wrong move after a missing `[%clk]` comment. New `readClocks` keeps one slot per ply and refuses to guess; errors and moves come from the same readings; database version 6 recomputes stored clocks (D-072).
- Opening highlights ignored the colour filter. They now use the table's filters; a Playwright test clicks every highlight (D-073).
- Historical XP read the current mistakes. Attempts now record kind, length, help and difficulty; database version 7 stamps older ones; API migration 0006 adds four nullable columns; backups are version 3 (D-074).
- Old-scale puzzle ratings with 30+ games were kept unchanged. Every old rating is now migrated once: replayed from first attempts when 80% are known, otherwise kept with a widened deviation; the old value is kept (D-075).
- The benchmark laptop is a ThinkPad T470 with an i5-7200U, not an i5-7300U; the script now prints the CPU (D-076).
- Learn note 34, glossary (+5), interview questions (+3).
- Tests: core 342, web 115, API 65, e2e 7.

## Live-test fixes (Dec 20)

Haseeb tested the live site on a laptop window and a phone with games from two accounts and sent 12 items. All are on the branch `claude/live-test-fixes`, which starts from `claude/data-integrity-pass` (still not merged). Nothing was deployed.

- Boards fit the window height; tables scroll in their own box; Mistakes and Openings tables use the full width (D-080).
- Puzzles: prompt above the board on phones, filters fold away, no slide-in, the opponent's last move is played first (D-080).
- Typed moves under every playable board (D-080).
- Review lines say which move they follow; green and red arrows with a key (D-080).
- Import: newest 10 games first, measured time estimate, "1 background worker" (D-080).
- Account filter in the header (D-078).
- More tactics named (D-079); database version 8.
- Meta and preview tags, robots.txt, sitemap, sample games button, README GIF (D-080).
- Buy me a coffee link hidden until there is a page (D-077). Hover never looks like a second selected menu item.
- Learn note 35, glossary (+4), interview questions (+2).
- Tests: core 347, web 122, API 65, e2e 8.

Free custom-domain options for item 11: `is-a.dev` (free subdomain, request by pull request on GitHub) or `js.org` (free for JavaScript projects, also by pull request). Both point a CNAME at the `pages.dev` address. A domain of your own (about $10 a year) needs Haseeb's go.

## Bigger board in the middle (Dec 23)

Haseeb likes that Lichess's board is big and in the middle in review, analysis and exploring. Our three board pages now work the same way (D-140, learn note 45).

- `components/BoardStage.tsx` is the shared layout. From 1280 px wide the board is exactly in the middle, with the tools on its right and the graph or related games on its left.
- Nothing sits under the board, so it gets the height. On a 1366 x 650 window the board went from 455 to 544 px in the review, from 358 to 544 on the analysis board, and from 344 to 544 in the explorer.
- Between 960 and 1280 px the board is on the left with the tools beside it. Below that everything is one column, and on a phone the board takes nearly the full width.
- Deja vu got the same layout with D-130 to D-133.
- Later the same day Haseeb asked for it in Puzzles too (D-141). On a 1366 x 650 window the puzzle board is 544 px and in the middle; before, it was never more than 480. The question and the buttons are on the right, the filters and training sessions on the left. On a phone the question stays above the board.
- The Mistakes page has it too (D-142). A mistake opens on a 544 px board (1366 x 650 window), with why it was wrong on the right and the other mistakes on the left. Its address has the mistake in it, so Back returns to the table.

## Open-source study and puzzle feedback (Dec 22)

Haseeb asked for a full analysis, ideas from open-source apps, and better existing features. The findings, the projects studied and 10 ranked recommendations are in docs/archive/improvement-report.md. The first five are built on the branch `claude/project-thread-ik8jsr`, which starts from `claude/live-test-fixes` (still not merged). Nothing was deployed. No database version, API or backup change.

- Due reviews come before new puzzles (D-081).
- Practice before the review date doesn't retire a puzzle (D-082).
- The game move is never accepted as the answer (D-083).
- Wrong moves get a reason, finished puzzles an explanation on the same board (D-084).
- Weak spots compare phases by errors per 100 moves (D-085).
- Small fixes: letters under the board line up with their squares, opening names and the note under the Games table on phones, "1 puzzle".
- Learn note 36, glossary (+5), interview questions (+3).
- Tests: core 364, web 129, API 65, e2e 9.
- Not tested: a live import from Chess.com (the cloud machine can't reach it).

## Import newest and all games, deja vu without lost endgames (Dec 22)

Haseeb asked for these four. Branch `claude/project-thread-kkzz6u`, from main.

- "Import newest games" on the Import, Games and Overview pages (D-087).
- "Import all games": a tick in the form and a button per account (D-087).
- The username is remembered (D-087).
- Deja vu leaves out endgames already lost (D-086).
- Learn note 37, glossary (+2), interview questions (+1). Tests: core 368, web 140, API 65, e2e 10.
- No new database version, no API change.
- Not tested: a live import from Chess.com (the cloud machine can't reach it).

## Opening explorer and insights (Dec 22)

Haseeb asked for useful opening insights and an explorer as good as Lichess's. Learn note 39.

- Openings has three views: Insights, Explorer, All openings (D-100).
- Insights: opening mistakes you repeat, lines that go badly or well, your repertoire.
- Explorer: play any move, see your games, Lichess players near your level and masters. Lichess players need a free Lichess login; masters don't (D-101).
- No database version, API or backup change.
- Tests use a fake Lichess. Against the real one, master data and the cross-site headers were checked; a full login was not, because it needs an account.

## Better game review (Dec 22)

Haseeb said the game review needs a lot of work. An earlier pass the same day had found nothing wrong with it, so this one read the comment of every move in the four sample games and compared the page with Lichess, Chess.com and Chessiro.

- Wrong material claims fixed: an even trade was called "3 points worse off". Also fixed on the Mistakes page and in puzzles (D-090).
- Every move has a real comment (D-091). Before, 311 of 352 were one of three fixed sentences.
- Story of the game, accuracy per phase, time per move with a chart, clocks beside the names (D-092).
- Book moves and opening names (D-093).
- Learn from your mistakes, inside the review (D-094).
- Both engine lines play on the board, "Next key move", marks on the board, flip board, a move list that follows (D-095).
- Learn note 38, glossary (+4), interview questions (+3). Tests: core 396, web 141, API 65, e2e 11. No database, API or backup change.
- Not done: the Mistakes page and puzzles don't know the move before a mistake, so taking back can still read as winning a piece there. Trying your own moves in the review still means opening the analysis board.

## Next

From docs/archive/improvement-report.md, in order: mark puzzles where nearly any safe move works, errors by time spent on the move, "Saved" next to "Converted". Older ideas, none started:

1. **Server-side engine lines.** The best line and refutation are stored only in the browser. Sending them with the mistakes (a small migration) would let explanations work on a new device without running Stockfish again.
2. **Opening and pattern trends over time.** Per opening, most players have too few games for an honest 10-vs-10 comparison. A Bayesian estimate or a longer window would make this possible.
3. **Color in the mistake filter**, so the Openings links can keep "as White" or "as Black".
4. **A real offline mode** (service worker that keeps COOP/COEP and updates cleanly, D-069).
5. **Sync the puzzle rating** to the account (it is still local to the browser).
6. **Puzzle ids per account.** Two Chess.com accounts of one user in the same game would share a puzzle id. Rare, but the id should include the account.
7. **More tactic names.** Quiet first moves are done (D-079). "Double attack" and "trapped piece" would need new tags on the server.
8. **Buy me a coffee URL** in `apps/web/src/links.ts`, when Haseeb makes the page.

## Answered

- GitHub: public repo approved and created (Dec 15).
- Chess.com test username: `haseebatchess`.
- Buy me a coffee: no page yet. Placeholder in `apps/web/src/links.ts`.
- Hosting: free `pages.dev` address; Neon dev branch for local API work (D-008).
- Accounts: Haseeb created Cloudflare and Render and connected them to Claude; Neon was in progress (Dec 15). Another thread is setting up Neon and Render.

## Progress page with insights (Dec 22)

Haseeb said the page doesn't look good, 10 games is too few, and asked for something like Lichess's Chess Insights and Tutor. Branch `claude/project-thread-9w3xk7`.

- Trends compare 20 games with 20, with an early look from 20 games, and 50 or 100 when there are enough (D-110).
- New Opponents view: you against the opponents you met, from analyses already saved (D-111).
- New Explore view: 5 measures, 11 splits, 10 ready questions (D-112).
- The page is split into Trends, Opponents, Explore and Practice. No database change and no new engine work.
- Learn note 40, glossary (+5), interview questions (+2).
- Not built then: a comparison with all players of your rating, and filters inside Explore. Both came on Dec 23.

## Lichess-style Insights and Tutor (Dec 23)

Haseeb wants Lichess's Insights and Tutor for his Chess.com games. Branch `claude/project-thread-o9nqb9`, learn note 46.

- Insights (was Explore): filters, "Look closer", 6 new splits, 2 new measures, 18 questions, wins/draws/losses in the score (D-150).
- Tutor (was Opponents): "Work on next", strengths, and a comparison with Lichess players at about your level (D-151).
- The Lichess averages come from 1,080 random rated games, played on the first day of September, October and November 2026 (45 per time control and 200-point band), analyzed here with the app's engine at depth 14. More games would make them sharper: run `build-levels.ts` again.
- No database, API or backup change.
- Tests: core 461, web 158, API 65, e2e 14. Not tested on Haseeb's own games.
- Not built: advice per opening in the Tutor (the Openings page has it), and averages for daily games.

## Deja vu that fixes mistakes (Dec 23)

Haseeb approved all five changes. Branch `claude/project-thread-bopkyt`.

- Positions are ranked by points lost (D-130) and merged into one entry per line (D-131).
- Each entry shows the moves you play there, how each one scored, and the better move.
- "Drill this position" plays it against Stockfish until three clean rounds in a row (D-132).
- "Getting better", "Fixed" and "Same mistake again" come from your games, with news after each import (D-133).
- The page uses the big centered board layout (`BoardStage`, D-140, from PR 6), with the list on the left and the filters folded.
- Learn note 44, glossary (+5), interview questions (+3). No database version and no API change.
- Not done: drill results are not synced to the account. A first import after this update shows no news for games imported before it.

## Phase buttons in Deja vu (Dec 23)

Haseeb asked for simple Opening, Middlegame and Endgame filters for pawn structures. Branch `claude/project-thread-7o66nu`.

- All, Opening, Middlegame and Endgame buttons on both tabs, with counts; the other filters stay folded (D-160).
- A pawn structure's games, slips and points are counted per phase.
- Pawn keys and phases are worked out once per game, so changing a filter takes about as long as before.
- Learn note 44 updated. No database, API or backup change.

## Puzzles: the whole line and a clear success (Dec 23)

Haseeb said solving a puzzle gives no real reaction, and long puzzles stop after one move. Branch `claude/project-thread-bqobo9`, learn note 50.

- A puzzle lasts as long as its idea, and the opponent answers from the engine's line (D-170).
- A success moment on the board and a card that says what you did well (D-171).
- No database version, API or backup change.
- Not done: sound. Another good move that lets a won piece go is still accepted when the position stays winning.

## True reasons and playable mistakes (Dec 23)

Haseeb's report: some moves in the review get a wrong explanation, and mistakes aren't playable.

- Explanations compare your line with the better one, and say when there is no clear reason (D-180). The same text is on the Mistakes page and in puzzles.
- "Try a better move" on every error in the review and on an opened mistake: you move, the engine judges and replies (D-181).
- Learn note 49, glossary (+2), interview questions (+2). No database version and no API change.
- Not done: tactic labels already saved on old mistakes are not recalculated, so an old "deflection" badge can stay.

## Critical review (Dec 23)

Haseeb asked for a thorough critical analysis with improvements. Findings, numbers and the next ideas are in docs/archive/critical-review.md. Branch `claude/project-thread-bbmc0a`, waits for his go.

- Built: one rule for a right puzzle answer (D-190), weak spots against opponents (D-191), training first on the home page (D-192), fast page loads (D-193), lasting storage (D-194), recovery after an update (D-195), clearer import (D-196), new password ends other sessions (D-197), darker gold text.
- No database version change here or on the server.
- After the deploy: check that `/assets/nope.js` answers 404 on the live site.
- Next: compare tactics with opponents.

## Error reports and safer starts (Dec 23)

Haseeb connected Sentry and Vercel and asked to improve the app with them. Branch `claude/project-thread-qep2xa`.

- Vercel's error list (7 days): two failed API starts after deploys, from two copies running the same migration. Fixed with a lock (D-201).
- Errors of the site and the API go to Sentry, without personal data (D-200). Projects `movetrace-web` and `movetrace-api`. `SENTRY_DSN` is set in Vercel for production.
- A page that needs over 10 seconds to load is reported too, to find the cause of the slow Import page on Dec 23. It loaded in about 0.9 seconds in 6 tries, so that cause is not known yet.
- Privacy page updated. Learn note 52, glossary (+6), interview questions (+3). No database change.
- Live since Dec 23 (PR 15). A test error from the live site arrived with the right file and line. It also had a city. PR 17 fixes that (D-200) and retries when the main file is missing during a deploy (D-202).

## One look for every page (Dec 23)

Haseeb installed the frontend-design plugin and asked to use it to improve the app. PR 16, branch `claude/project-thread-xz7ihm`. Haseeb said to put it live on Dec 23.

- Built: one set of colors and one font for all pages (D-210), and a home page that shows the first puzzle (D-211). Learn note 53.
- Same features as before. No database or API change.
- Checked on every page: laptop and phone width, and text contrast in both themes.
- The recording in the README (`docs/demo.gif`) kept the old look until Dec 24.

## No repeated puzzles, and auto-next (Dec 23)

- A missed puzzle comes back the next day, not after 10 minutes. New puzzles lead, every third one is a review (D-220).
- The same position from several games is one puzzle. Skipped puzzles go to the end for a day. Practice sets leave out what you did today.
- A "Review" badge says when you tried a puzzle before.
- After a solve the next puzzle opens by itself after 3 seconds, with a switch (D-221).
- Learn note 54. No database or API change.

## Deja vu, second round (Dec 23)

Haseeb asked to refine Deja vu further. I ran it on 1,345 real, analyzed games of four Lichess players (public data, not kept in the repo).

- The same mistake in nearly the same position is one entry now (D-230). It finds 1.4 to 9 times the points that exact repeats found.
- The list starts with repeated mistakes; positions where nothing went wrong are folded away (D-231).
- The page says why the move is wrong, and the drill goes through all positions of the mistake (D-232).
- Learn note 55. No database, API or backup change. Not tested with Haseeb's own games: the server has no moves, only his browser does.

## Is the analysis right for every level? (Dec 23)

Haseeb shared an outside review. This part covers its points 1 and 6: accuracy per level, and trust in Deja vu.

- 750 moves from 162 real games (800 to 2400; bullet, blitz, rapid) judged by the full Stockfish. 96% of the mistakes are real. Numbers in docs/accuracy-check.md, script `check-accuracy.ts` (D-240).
- Deja vu: unrelated mistakes are no longer grouped, and "played it right" counts only where your usual move would have been wrong (D-241, D-242).
- Puzzles: what went wrong is said afterwards (D-243), and near misses are no longer misses (D-244).
- Already done before the review: a wrong puzzle move gets a reason (D-084).
- Learn note 56. No database, API or backup change.
- Not done: a button to report a wrong Deja vu group. It would need a place to collect the reports.

## One recommendation on the home page (Dec 23)

From an outside review: compare tactics with opponents, give one clear answer to "what should I work on?", a weekly summary, and check if practice shows in later games.

- Weak spots compare you with your opponents in everything, tactics too (D-250). The full table is on the Mistakes page.
- The home page names one priority with its evidence and one exercise (D-251), and tells your last 7 days (D-252).
- The Progress page compares practiced with unpracticed positions in your later games (D-253). It shows only after a practiced position came back.
- Checked on 290 public games of four Lichess players: no clear weakness in any of them, and a repeated mistake in all four. So most players will first get "stop playing this move here".
- Learn note 57. No API change and no new database version. A backup can hold one new optional date.
- Not checked with Haseeb's own games.

## Sync and accounts, more reliable (Dec 23)

From sections 4 and 5 of the outside review Haseeb pasted. Each claim was checked first; all were right.

- Large accounts are restored in pages, with progress, and go on after a broken connection (D-260).
- Two devices no longer decide by their clocks which review is newer (D-261). Signed-in devices now also fetch each other's progress when the app opens.
- Expired sessions are cleared at login (D-262). Login limits are shared by all copies of the API (D-263).
- `COOKIE_SECURE` was already on for the live site. It is now also the default (D-264).
- Migration 0007: new columns, a table and a sequence. Nothing is changed or removed. Learn note 58.
- The error report right after PR 19: Sentry has none from that time and dropped none, so it never arrived. Cause unknown.
- Left for later: password reset (needs an email service), offline use.

## Second outside review, phase 1: correctness (Dec 23)

Haseeb pasted a second review and asked to do it phase by phase. All five claims about correctness were checked first and are real. The phases: 1 correctness, 2 chess reliability, 3 performance, 4 training, 5 navigation, 6 offline and restore.

- Games set up with Black to move are read right (D-270).
- Clock advice uses the time before the move (D-271).
- Two players of one game can both be imported; old mix-ups are repaired once (D-272).
- An older analysis can't replace a newer one, and dropped mistakes disappear on every device (D-273).
- Migration 0008: one new column that can be empty. No new database version in the browser. Backups are version 4. Learn note 59.
- After the update, each browser sends the games with mistakes once more, to add the new clock value.

## Second outside review, phase 2: draws by repetition (Dec 23)

- The engine gets the moves before each position, and a game that ended by repetition or the fifty-move rule is scored as a draw (D-274).
- The Games page offers a new analysis for games that repeat a position. The others don't need one.
- New check with 300 known sacrifices: none is called a mistake (D-275). Missed mistakes were measured in D-240 already (about 1 in 5), so that part was not done twice.
- No database change. Learn note 60.
- Found by a browser test on GitHub: a skipped puzzle could come back when the page was reloaded at once. The skip is now saved before the next puzzle shows.

## Second outside review, phase 3: performance (Dec 23)

- After an update, browsers download 76 kB of app code and not 180 kB (compressed). React and Dexie are in a file of their own (D-276).
- Measured and not changed: puzzle order, the reports, and saving in the middle of a game (D-277).

## Second outside review, phase 4: training (Dec 23)

- Mistakes are synced with their engine lines, so puzzles have full length on a new device (D-278). Migration 0009: three columns that can be empty.
- New tests: answers that save a draw, and lines that end early. The rest of this phase existed already (D-190, D-244, D-253).

## Second outside review, phase 5: navigation (Dec 23)

- The menu has five groups: Home, Games, Training, Insights, Settings (D-279). All old addresses work. The clock report is in the menu now.

## Second outside review, phase 6: offline and restore (Dec 23)

- After the first visit, Movetrace opens without internet: analysis, puzzles and all pages work (D-280). Importing and syncing need a connection. Learn note 61.
- An open tab still finds its files after an update, because the version before is kept.
- Old backups (versions 1 to 3) are restored in tests, with an analysis from before the new rules (D-281). No bug found.
- To check after this goes live: open the site once, turn off the internet, reload.

## Lichess puzzles for weak spots (Dec 24)

Haseeb asked to go on with the recommended improvements. This is the first one.

- 20,665 puzzles from Lichess's free set, by theme and level, as files in the app (D-300).
- A page with sets of 10 for your weak spot, at your level (D-302). Links on the Mistakes and Puzzles pages, after a session, and on the home page when nothing else waits.
- Your own mistakes stay first: these puzzles give no XP and change no schedule (D-301).
- Learn note 65. No API change and no new database version. A backup can hold one new setting.
- Not done: syncing this practice to the account. Checking the starting level with real players.

## Faster start (Dec 24)

- The home page shows its top part after 0.6 s where it took 3.0 s, and never freezes (2,300 real games, page slowed down three times). D-320 to D-323, learn note 70.
- The few hung loads of Dec 23 could not be reproduced. The live site was opened 543 times in a row, also while two updates went live. The slowest took 3 seconds. No cause is proven. A load over 10 seconds now offers a reload and is reported (D-324).
- Not done: Deja vu, Games and Progress still do their sums on the page.

## A clearer Settings page (Dec 24)

Haseeb wrote "improve settings". He named no problem, so I tried every button of the old page first and fixed what was wrong. Then I rebuilt the page.

- Four faults are gone: a second account that looked synced while it had no puzzles (D-344), "Clear this browser" that left you logged in (D-345), a login form for logged-in players without internet, and answers that came out of sight (D-340).
- The page has six sections, links that stay in view, and one row for each setting.
- New: board colors, letters and numbers, dots on possible moves, and a board to try them on (D-341). Getting new games when the app opens (D-346). Removing one Chess.com account (D-342). Logging out other devices (D-343). How much is saved here, and when you made the last backup.
- Learn note 75. The API has two new routes and migration `0010`, which only adds a column and two indexes. No new version of the browser's database.
- Not done: resetting a forgotten password (needs an email service), changing your email address, sounds, other piece sets.
- Known: a browser that logged out before this update doesn't know whose data it has, so it can't ask the first time another account logs in.

## Two Chess.com accounts, kept apart (Dec 24)

Haseeb has two accounts and wrote that games and stats mix after importing the second one.

- The saved games were never mixed. The filter in the header started at "All accounts", so every page added both together.
- Now one account shows at a time, and an import switches to the imported one. "All accounts" is still there if you choose it (D-360).
- Puzzles that come back after a login on a new device know their account (D-361). The API sends one more field. No migration, no new version of the browser's database.
- Level, streak, daily goal and puzzle rating stay shared. Learn note 80.
- Not tried: Haseeb's own two accounts on the live site.

## Open asks for Haseeb

1. **Buy me a coffee URL**, whenever you make the page.
2. **One real Chess.com import and one "Connect Lichess" login.** Neither can be tested without a real account.

(The hosting asks are done: the web app is on Cloudflare Pages and the API on Vercel, D-031.)

## Questions about the plan

- The plan's "who writes what" table says you write the core logic. Your brief says I implement everything. I followed the brief (D-001).
- The plan's CI section says "deploy on merge to main". Deploys need the hosting accounts, so CI only checks for now; deploy steps come in Phase D.
- The plan says pattern stats are SQL on the server. Deja vu needs every position of every game, which only the browser has, so the main deja vu view runs in the browser. The server has the SQL version for mistakes (D-021).

## Known limitations so far

- Tactic detection proves tactics from the engine line; a tactic may start on the line's first, second or third attacker move (D-079).
- Puzzles are at most 4 moves long, the length of the stored line.
- Puzzle difficulty is an estimate from one game rating and the position, not a rating calibrated from many players.
- Old attempts did not record hints or retries, so a rebuilt rating counts their solves as clean. Attempts since D-074 record them.
- Attempts whose mistake was already gone before D-074 have no record of their puzzle; their XP uses the fallback (a one-move mistake, 10 XP) and they are left out of a rating replay.
- Mistakes analyzed before D-072 from games with a missing clock comment had no clock; database version 6 recomputes them from the PGN, but a mistake restored from the server without its game keeps what it had.
- Analysis uses the lite Stockfish network at depth 14.
- On a new browser, games have to be re-imported (or restored from a backup) for deja vu and the Games page. Puzzles and reviews come back from sync right away. Engine analysis is never synced; a backup carries it.
- After a device takes over a newer analysis from another one, its Insights still use its own engine scores (D-273).

## A deep scan for one game (Dec 24)

Haseeb saw a fast and a deep scan in open source apps, and asked for research and then the feature.

- Read the code of Lichess, fishnet, En Croissant, Chesskit and WintrChess, and measured four depths (accuracy-check.md).
- A "Deep scan this game" button in the review. It finds 92 of 100 real mistakes instead of 81, and lists the moves where it disagrees with the normal scan (D-370).
- It goes on while you use other pages (D-371). It changes no stats, mistakes or puzzles (D-372).
- The button first sat too low and only on the summary, so Haseeb couldn't find it. Now it is at the top of the panel in every view (D-373).
- Long games (rapid, daily, or 40 moves and more) have a "Deep scan" link in the Games list too (D-374).
- Learn note 81. No API change. The browser's database is at version 9 (one new index).
- Not measured: the time on Haseeb's laptop. On the 4-core test machine a game took 20 to 30 seconds.

## Play the line yourself (Dec 24)

Haseeb asked to play the correct moves on the board instead of clicking e3, f4.

- After a puzzle (own and Lichess), in the review, in "Learn from your mistakes" and on the Mistakes page (D-380).
- In the walk through a game, pieces can be moved. On the analysis board, the game's next move stays in the game (D-381).
- Fixed on the way: in "Learn from your mistakes", a line move left on the board could stay there for the next question.
- Learn note 82. No API or database change.
- Not built: a button that plays the line by itself.

## A Progress page that answers its own question (Dec 24)

Haseeb asked for thorough research and a critical look at Progress, and to make it better.

- Accuracy can't answer "Are you improving?". In rapid, 20 games against 20 only notice a jump of about 680 rating points. The numbers are in progress-review.md.
- The rating answers it now, next to what luck alone can do. It needs no analysis. The card on the home page does the same (D-390).
- Below it, what changed in your moves, part by part: opening, middlegame, endgame, errors, time trouble, chances, tactics. Better or worse is only said when luck is very unlikely (D-391).
- The time control and the number of games stay when you switch to Insights or Tutor. Nothing else changed in those two.
- Practice shows how many of your own mistakes you have learned (D-392).
- Learn note 85. No API change, no new version of the browser's database, no new request to Chess.com.
- Not tried: Haseeb's own games. A deep scan doesn't change any of these numbers.
- Seen on the way, not changed: the advice on the home page can say "it costs you about 0.0 points every 20 games".

## Newest games in every time control (Dec 24)

Haseeb saw that "Import newest games" brought only rapid games. Branch `claude/project-thread-2kxom2`.

- Cause: the button kept to the time controls of earlier imports, and the first form ticked only rapid.
- Now it adds bullet, blitz, rapid and daily, and all four are ticked in the form (D-400).
- Older blitz and bullet games come with one click on "Import all games". The Import page says so.
- Variants like Chess960 are still skipped, because the app can't analyze them.

## No more "0.0 points" advice (Dec 24)

The home page could say that a mistake "costs you about 0.0 points every 20 games". Haseeb asked to hide that.

- Advice needs a cost of at least 0.05 points every 20 games now, the smallest that is not shown as 0.0 (D-410). Otherwise the page shows the daily training.
- Weak spots on the Mistakes page: a cheap one says "It costs you hardly any points." The others said "points points", that is fixed too.
- Learn note 57 is updated. No API or database change.

## Draw arrows on the boards (Dec 24)

Haseeb asked for the arrows of Chess.com on every kind of board. Branch `claude/project-thread-kr8xet`.

- Right button and drag for an arrow, right-click for a circle, left-click to clear. Shift, Ctrl and Alt change the color (D-420).
- It works on puzzles, Lichess puzzles, mistakes, the review, analysis, the opening explorer, Deja vu with its drill, and the board in Settings, where a line of text explains it. Browser tests draw on each of them.
- Learn note 90. No API or database change.
- Not built: drawing on a phone, and bent arrows for knight moves.
- Not tried: a real Windows browser. Windows opens the right-click menu when the button is released, also beside the board. That is stopped, and a test plays those events.

## A reviewed game counts as analyzed (Dec 24)

Haseeb asked why a game he had reviewed still had no accuracy in the Games list. Branch `claude/project-thread-9xjg2u`.

- Cause: the review saved its scan only for itself. The list reads another table, which only "Analyze" filled.
- Now a finished review also saves the accuracy, mistakes and puzzles of a game that had none (D-430). Games reviewed earlier get theirs when the app opens.
- A deep scan still changes no numbers.
- The suggested batch stays at 10 until 10 games are analyzed.
- Learn note 91. No API change, no new version of the browser's database.

## Fixing weak spots in what we built (Dec 24)

Haseeb asked for a phase that finds and fixes what is weak, compared with open-source and closed-source apps. No lessons, no new features. Branch `claude/project-thread-6bre9w`.

- The comparison, the ranked problems and what could come next: [weakness-review.md](weakness-review.md).
- Puzzles: a double click counts once, and a late engine answer can't land on another puzzle (D-440).
- "Better" or "worse" for a weakness compares games of one time control only (D-441).
- "Analyze" waits for a running deep scan. A new version of the site waits for a deep scan and an import (D-442).
- Games page: filters, analysis of the filtered games, cards on a phone, a number box that can be emptied (D-443).
- Learn note 92. No API change, no new version of the browser's database.
- Open: a real Chess.com import and "Connect Lichess" need Haseeb's own browser.

## Security (Dec 24)

Haseeb asked to make the app safe against hacking. Branch `claude/project-thread-evwkfp`.

- Attacked a local copy, never the live site. Each attack is a test now: `apps/api/test/attacks.test.ts` and `e2e/security.spec.ts`.
- Google linking, password guessing, common passwords and sign-ups: D-450, D-451.
- The browser runs only our code, and no site can frame the app: D-452.
- Storage limits, cleaner logs, safer GitHub Actions, no known vulnerable package: D-453.
- The whole git history was searched for keys and passwords. None found.
- Learn note 93. No database migration.
- Open, for Haseeb: two-step login at all hosts, Dependabot alerts and a rule for `main` on GitHub.

## Endgame tables: measured, not built (Dec 24)

- The question was if Lichess's endgame tables would make endgame verdicts better. They would, in 1 of 200 games (D-460, accuracy-check.md).
- No code changed.

## Better to look at and to use (Dec 24)

Haseeb asked for better UI, UX and "other functioning related things", and no pile of new features. Branch `claude/project-thread-j4xk2b`.

- What was wrong, how we know and what changed: [ux-review.md](ux-review.md). Decisions D-470 to D-481.
- Faster: puzzles, home page and Deja vu (D-470, D-471, D-477). Every page opens at once on its first visit too (D-481).
- One menu that stays put, a bar at the bottom on a phone, and a Back button that keeps your place (D-472, D-473).
- One fixed place for the answer and one for the buttons on every board page (D-474).
- Games, Mistakes and Import start with what you came for (D-475, D-476, D-479).
- Empty pages have the one button that helps, and a player who solved everything reads when the next puzzle comes back (D-478).
- A failed sync always tries again (D-480).
- A new recording and new demo steps in the README, and a new picture for links to the site (`og.png`). All three still showed the old pages.
- Learn notes 94 to 96. No API change, no new version of the browser's database. Saved games, puzzles, progress and logins stay as they are.
- Checked: 576 tests in core, 370 in the web app, 120 in the API, 53 browser tests, an accessibility check of 15 pages, and pictures of every page before and after.
- Live since Dec 25 (PR 44). A browser with games from the old version kept its games, analyses and mistakes.
- An unused Cloudflare Worker with the same name as the site put a red cross on every commit on GitHub. It is disconnected since Dec 25. The site comes from the Pages project.
- Open: a look at it on Haseeb's own laptop and phone.

## Found by search engines (Dec 25)

Haseeb asked to improve the site's SEO as a whole. Branch `claude/project-thread-jocl7b`.

- For a search engine the site was two pages, because the app's pages are behind a `#`. Now there are four more, each about one thing people search for (D-490).
- The home page has text without JavaScript (D-491). A clearer title, a correct sitemap and information about the app (D-492).
- Lighthouse, on a local copy: one of the new pages gets 100 in performance, accessibility, best practices and SEO.
- Learn note 97. No change to the API or to the browser's database.
- Live since Dec 25 (PR 46). The site is registered in Google Search Console (D-493).
- Open, for Haseeb: put links to the site where chess players are. That matters more now than further changes to the code.
- Open: an own domain. `movetrace-54w.pages.dev` is hard to remember. When it changes, the address is in `index.html`, the pages in `public/`, `robots.txt`, `sitemap.xml` and `seo.test.ts`.

## Better labels and explanations (Dec 25)

Haseeb asked to improve how the app works as a whole. We took it as: make what is there more right, and add no features. Branch `claude/project-thread-xtlue0`.

- Tested every feature with the games of two strong public players (439 mistakes).
- "Hanging piece" is no longer given to even trades. That was 23 of 74 (D-500).
- A sacrifice is explained by what comes after it, also in Deja vu (D-501).
- New label "Missed free piece", for a piece you could have taken and didn't (D-502).
- Saved mistakes get the new labels when the app opens (version 10 of the browser's database). No new analysis is needed. The API gets one more tag (migration 0011).
- Measured and not built: three ideas for faster analysis and fewer easy puzzles (end of decisions.md).
- Learn note 98.
- Checked: 590 tests in core, 383 in the web app, 120 in the API, 55 browser tests, and the upgrade on a browser profile that the old version had filled with 833 games.
- Live since Dec 25 (PR 48). Open: a look at it with Haseeb's own games.

## Better numbers on the Games page (Dec 25)

Haseeb asked to improve the stats of the games section. Branch `claude/project-thread-flxohw`.

- Four numbers above the list, and they follow the filters: score, accuracy next to the opponents', blunders per game, wins that slipped (D-510).
- Each game shows your color, the opponent's rating, both accuracies and your mistakes. "Was winning" opens the move where the win got away.
- New filters: your color, and "Winning, not won". The column "Moves" stays, because Haseeb asked for it.
- Learn note 99. No change to the API or to the browser's database, and no new analysis is needed.
- Live since Dec 25 (PR 49). Open: a look at it with his own games.

## Plan v3: six improvements (Dec 25)

Haseeb asked what else to improve, for a plan, and to start building it. Branch `claude/project-thread-debmei`. The plan with its numbers: [plan-v3.md](plan-v3.md).

- Deja vu knows all your games a few minutes after an import. The engine checks only the positions that come back (D-520). "Went wrong in 4 of 6 games" now counts only games where it could go wrong (D-521), and a mistake made twice is listed too (D-522).
- Every opening mistake you repeat has a drill. The Openings page and Deja vu show the same numbers (D-523).
- An analysis takes about a third less time (D-524).
- New page "Win it back": play on from where a won game got away. The home page offers one game a day, and it comes before the usual advice (D-525).
- New puzzles come from recent games first (D-526).
- After an import by hand the app asks once whether new games should come by themselves (D-527). The home page keeps its headline while they are analyzed, and a tab that stays open starts over after an hour (D-528).
- Learn notes 100 to 105. No change to the API. The browser's database gets version 11, with one new table that can always be made again. Saved games, analyses, puzzles and progress stay as they are.
- Checked: 619 tests in core, 414 in the web app, 120 in the API, 59 browser tests. A browser that the live version had filled with 120 games kept every row after the update.
- Live since Dec 25, 15:24 UTC (PR 51).

## Tested with Haseeb's own games (Dec 25)

He allowed api.chess.com, so his 4,881 games went into a test browser: import, the check of repeated positions, 100 games analyzed, and then every page. All pages work. Four faults showed up that no test with a few games could show.

- One wrong move counted in many entries of Deja vu. Now each position has one usual mistake (D-529).
- Deja vu stood still for 1.5 seconds when it opened and at every filter. The worker makes the lists now (D-530).
- The list jumped to the top when you opened an entry, and the filter box closed by itself (D-531).
- A long analysis got in the way of the other pages, and more so the more games were analyzed. Deja vu didn't open at all meanwhile. Pages now read only new analyses (D-532), and reports rest between two runs (D-533).
- Added: Deja vu says when your results disagree with Stockfish (D-534).
- "Win it back" works with his games: 15 of his 65 winning games in the newest 100 were not won.
- His 20 most expensive repeated mistakes were searched again to depth 18. 18 lose 10 points of win chance or more, the other two lose 9.
- Learn note 106. No change to the API. The browser's database gets version 12, with two indexes. No saved row changes.
- Checked: 622 tests in core, 425 in the web app, 120 in the API, 60 browser tests.
- Open: Haseeb's go to put it live. How long the first check of repeated positions takes on his laptop: 7 minutes here, so about 20 there.

## Bots and AI attack tools (Dec 29)

Haseeb asked for protection against AI attack tools like ARTEX, bots and other likely attacks.

- The API only answers our own site, and Cloudflare forwards only real paths (D-540).
- A pause for probing, limits for the whole site, and one report to Sentry when they are reached (D-541).
- Leaked passwords are refused (D-542). Deleting an account needs the password or a new Google login (D-543). The Google login has PKCE and a nonce (D-544).
- New packages wait three days, and a weekly job checks for known holes (D-545). CLAUDE.md has three new safety rules.
- Learn note 107. No change to the databases.
- Checked: 622 tests in core, 425 in the web app, 136 in the API, 60 browser tests. Also through Cloudflare's own local server, with the secret on.
- Live since Dec 29 with Haseeb's go (PR 53). Checked on the live site: sign up, log in, sync, settings, deleting an account, a leaked password, the start of the Google login, and 403 for direct calls to the API.
- `DATABASE_URL` and `PROXY_SECRET` are now set for production only at Vercel. A preview of a branch builds, but its API can't start.
- Open: a whole Google login by Haseeb.
- Open, only Haseeb can do it: Dependabot alerts and a rule for `main` on GitHub.

## Migrations at deploy, fewer docs (Dec 29)

Points 8 and 11 of the outside review. Branch `claude/project-thread-0bt48n`.

- The database is changed by the build on Vercel, not by the API when it starts (D-590). A preview skips the step. A failed migration stops the deploy, and the live version stays.
- Tried on a real Postgres: all 12 migrations, a second run that finds nothing to do, and a sign-up on the built API.
- Plans, reviews and the diary moved to `docs/archive/` (D-591). New: [top-decisions.md](../top-decisions.md).
- Sync as two pictures, with what happens when devices disagree (note 118). Sync itself is unchanged.
- README: what is technically interesting comes near the top, decision numbers are gone, and it says who built it.
- Learn notes 117 and 118. No new migration.
- Live since Dec 29 (PR 54). The build log said "Migrations applied", and the API answers through the site.

## Clear puzzles, one set of numbers (Dec 29)

Points 2, 5 and 9 of the outside review. Branch `claude/project-thread-htxppu`.

- A mistake where four or more moves were good is no puzzle any more. It stays in the lists and the stats (D-550). The Deja vu session keeps the ones you repeat. In 115 real mistakes that was 4 in 10.
- The review uses the saved analysis, so a move has the same numbers on every page. The review of an analyzed game opens in about a second (D-551).
- Explanations name pieces and squares: "Fork: Bxe7 attacks your rooks on d8 and f8 at once." (D-552)
- Learn notes 108 to 110. No new version of the browser's database, no change to the API.
- Checked: 631 tests in core, 438 in the web app, 142 in the API, 62 browser tests. A real browser with the sample games: 7 serious mistakes gave 4 puzzles, and the review and the Mistakes page show the same numbers.
- After it goes live: players see fewer puzzles waiting. Old mistakes are checked in the background, newest first.
- Live since Dec 29 with Haseeb's go (PR 56). 50 of 51 browser tests passed on the live site. The last one looked for the font too early, and now it waits.

## Smaller pages, folders by feature (Dec 29)

Point 7 of the outside review. Live since Dec 29 with Haseeb's go (PR 57), checked there with 49 browser tests.

- The Puzzles page went from 901 lines and 26 states to 366 lines and one reducer (D-553). The review page went from 931 to about 240, with the rest in files of its own.
- `apps/web/src` has a folder for each feature (D-554). The paths in the notes are updated, except in `docs/archive`.
- Nothing changes for the player. Learn note 111.
- Checked: 631 tests in core, 451 in the web app, 62 browser tests.
- Not split yet: `sync.ts` (994 lines) and `DejaVuPage.tsx` (704).

## A demo with Deja vu, and a shorter menu (Dec 29)

Points 3 and 4 of the outside review, and its small layout remarks. Live since Dec 29 with Haseeb's go (PR 55), checked there with 48 browser tests.

- "Try it with sample games" loads 150 analyzed games of one anonymous player in about 4 seconds and opens Deja vu. The first entry went wrong in 14 of 14 games (D-570).
- The demo never goes to the server, also not when the visitor signs up (D-571).
- The menu has Home, Puzzles, Deja vu, Games and More (D-572). Every page and address is still there.
- Puzzles: three training sessions in sight (D-573), and the panel says which game the position is from (D-574).
- Review: whole names. Boards: dark rank numbers and file letters.
- One headline everywhere, and the first page says where games are kept (D-575).
- Found on the way: the Deja vu session on Puzzles missed mistakes before move 6. Now it has what the Deja vu page lists (D-576).
- Learn notes 113 and 114. No change to the API or to any database.
- Not done: the app reviews a demo game with the engine when you open it, as with any game. The session about points 5 and 9 works on that.

## Movetrace as an app (Dec 30)

Live since Dec 30 with Haseeb's go (PR 60), checked there with 21 browser tests and a real install in Chrome that opened offline.

- It can be installed on Windows, Mac, Linux, Android and iPhone (D-600 to D-602, note 120). More has "Install the app", Settings has the button or the steps, and an app that stays open offers a new version.
- Checked before that work: all tests, 49 browser tests on the live site, no errors in Sentry or Vercel, and 37 real games imported on the live site.
- Not tried on a real phone.

## An analysis that survives a locked phone (Dec 30)

Live since Dec 30 with Haseeb's go (PR 61). The first phase of the plan for the app.

- The screen stays on, a lock only pauses the analysis, and it goes on after the page was closed (D-610, D-611, note 121).
- Checked with unit tests and a phone-sized browser test that freezes and reloads the page. Not tried on a real phone.

## Analyzed on every device (Dec 30)

Live since Dec 30 with Haseeb's go (PR 62). The second phase of the plan for the app.

- The engine's results go to the account, and another device takes them after its import (D-612, note 122). New: table `game_analyses` (migration 0012), route `/api/sync/analyses`, version 13 of the browser's database.
- Measured with 5,000 games in a real Postgres: 7 MB, 11 s to send, under 1 s to read.
- Checked in two browsers, the second one without an engine. After the merge: the table is in the live database, and 12 browser tests passed on the live site.

## Share a game into its review (Dec 30)

Live since Dec 30 with Haseeb's go (PR 63). The third phase of the plan for the app.

- The installed app stands in the share list on Android and Windows. Everywhere else the link is pasted on the Games page (D-613, note 123).
- No change to the API or to any database.
- Checked with unit tests, browser tests and a phone-sized screen. Not tried with the Chess.com app on a real phone.

## One reminder a day (Dec 30)

Live since Dec 30 with Haseeb's go (PR 64). The fourth and last phase of the plan for the app.

- In Settings, Training, the player picks an hour. Then the device gets at most one message a day, only when puzzles are due and nobody practiced (D-614, D-615, note 124). It is off until someone turns it on.
- New: table `reminders` and column `mistakes.good_moves` (migration 0013), route `/api/reminder`, and a function that Vercel starts once an hour. No new secret and no new package.
- The signature was checked with Google's real push service. The first run on the live server, on the evening of Dec 30, worked and had nothing to send.
- Not tried: a real message on a real device.

## The site and the app, improved (Dec 30 and 31)

Live since Dec 31 with Haseeb's go (PR 65, D-620 to D-632, learn notes 126 to 130), checked there with 61 browser tests. On Dec 30 he asked for no more features, but for a thorough look and useful improvements. What we found, with numbers and in order, is in [site-and-app-review.md](site-and-app-review.md). In short:

- Deja vu, "This week", the training sessions and Openings show the last answer at once and the new one some seconds later. The app starts from its own copy, also on a bad connection.
- The first look through newly imported games takes 5 seconds instead of 33, for 4,887 games on our test computer.
- The daily review ends at the daily goal. N or Enter opens the next puzzle with one press.
- On a phone: the whole board when you turn it, games on the first screen of the Games page, the reason before the tools, and Back closes what is open.
- Explanations name a checkmate that a move threatens or stops.
- With an account, a second device has everything but the moves of the games: also drills, games won back, Lichess puzzles, both puzzle ratings, the daily goal, and the engine's answers for the positions you repeat. "Log in" is on its first page, and one press gets the games.
- New: version 14 of the browser's database (table `answers`, only a cache). On the server two tables (`training_results` and `repeated_positions`, migrations 0014 and 0015, which only add) and three routes (`POST /api/sync/results`, `POST` and `GET /api/sync/repeats`). No new package.
- Checked before the merge: 670 tests in core, 546 in the web app, 213 in the API, 80 browser tests, 15 pages in 12 window sizes, and the change from the old version to the new one and back on one kept database.
- Not tried on a real phone. Everybody's first sync with the new version is still to come: no test account is ever made on the live site.

## Phone speed, drills, brilliant moves and both sides (Dec 31)

PRs 66 to 69, all live since Dec 31 with Haseeb's go.

**Only rapid games, and drills without repeating** (D-640, D-641, note 135). He asked for both on Dec 31.

- A choice beside every "Analyze" button: all time controls, or only one. The browser remembers it.
- A drill in Deja vu is done after one right round. A miss brings back only that move.
- No new package, no database change.

**Quick answers on a phone** (D-633 to D-637, note 131). On Dec 31 Haseeb wrote that checking a move and the opponent's answer take long on his phone, and that Deja vu lags.

- The cause: up to six engines went on in the background, started by Deja vu or an analysis. They stop now while the player waits or touches the page.
- The next answer is worked out while the player thinks, a clear blunder is refused early, and the result shows before it is saved.
- Only the web app changed. No new package, no database change, no new route.
- Measured on a slowed-down computer, not on his phone.

**A mark on games with a brilliant move** (D-645, D-646, note 136). He asked for it on Dec 31, and for the total in Insights.

- A "!!" in the Games list says who played it and opens that move. A filter shows only those games. Insights has the total.
- The review no longer calls a move brilliant when the opponent can't legally take the piece.
- Games analyzed before are looked through in the background the first time you open Games or Insights.
- New: version 15 of the browser's database (table `brilliants`, only a cache). No new package, nothing on the server.
- Tried with the demo games and two public players. Not tried with Haseeb's own games or on a real phone.

**Play both sides in the review** (D-650, note 140). He asked on Dec 31 to play the opponent's moves himself instead of always getting the engine's best one. A switch under the board does that, also on the Mistakes page. Only the web app changed. No new package, no database change.

## New puzzles and the offline app (Jan 2, PR 70)

Live since Jan 2, 2027 with Haseeb's go.

He wrote on Jan 2 that the phone app is stuck and slow without internet, that puzzles repeat, and that he wants them from his newest games. D-651 to D-656, note 141. How other puzzle apps do it: [puzzle-apps-review.md](archive/puzzle-apps-review.md).

- On a connection without internet every puzzle move failed after 30 seconds. Now all files come from the phone's copy, and a move takes under half a second in our test.
- Only new puzzles, newest games first. Nearly equal ones count as one. The ones you did are in "Repeats", or mixed in again with a setting.
- Less waiting between puzzles, and Lichess puzzles near the player's level work offline.
- Only the web app changed. No new package, no database change, no new route.
- Measured on a computer that imitates a phone, not on his phone.
