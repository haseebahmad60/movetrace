# Final summary

Written when the MVP was finished (December 2026). Read this first, then [top-decisions.md](top-decisions.md), then follow the study order at the end.

## What was built

Movetrace is a chess trainer built around your own games. It imports Chess.com games, runs Stockfish on every position in your browser, and finds the moves that cost you the most. Those moves become puzzles that come back on a spaced-repetition schedule. The deja vu view shows the positions and pawn structures you keep reaching, with your score in them. An optional account syncs mistakes, engine results and everything you reached in training between devices.

All seven MVP items from CLAUDE.md are done. The numbers at the end:

- 135 unit tests in core, 28 API tests, 4 end-to-end tests (numbers after plan v2). All run in CI on every push.
- 100 rapid games analyzed in 12.6 minutes on a 4-core laptop (the limit was 15).
- 30 recorded decisions, 16 learn notes, 95 glossary terms, 55 interview questions.

## How it fits together

There are three packages, and the split follows one rule: chess logic has no idea where it runs.

- **packages/core** is pure TypeScript. FEN keys, win probability, the mistake classifier, motifs, puzzles, the scheduler and deja vu all live here. No browser, no server, no database. That's why it has most of the tests and why both apps can use it.
- **apps/web** does the heavy lifting. It fetches games from Chess.com one request at a time, runs a pool of Stockfish workers, and stores everything in IndexedDB. Every change that should reach the server also goes into a sync queue in the same transaction.
- **apps/api** is small on purpose. It handles accounts (argon2 hashes, hashed session tokens, httpOnly cookies), accepts batched uploads from the sync queue, and returns them on a new device. Postgres through Drizzle, with migrations in SQL files.

In production the browser only ever talks to one address. Cloudflare Pages serves the app and forwards `/api/*` to the API on Vercel through a Pages Function. That keeps the session cookie first-party and makes the CSRF story simple: SameSite=Lax cookies plus an Origin check.

The full picture, with a diagram, is in the README.

## After the MVP: plan v2

Haseeb then asked for a stronger core feature and gamification. docs/archive/plan-v2.md has the plan; all three phases are done:

- **E, sharper training:** puzzles from winning positions continue for 2 or 3 moves with the engine replying; mistakes in your repeated positions and structures get double weight and a Deja vu label, with a "Practice" button per pattern; the Mistakes page lists your weak spots. Learn note 15.
- **F, gamification:** XP, levels, a daily goal, a local-time streak, 13 achievements and a Progress page, all computed from the attempts log. Learn note 16.
- **G:** attempts and the daily goal sync back to a new device.

## The December improvement brief

Four phases after plan v2 (D-038 to D-047, learn notes 20 to 23):

1. **Reliability.** Sync deletes a queued row only after the server names it as saved, retries skipped rows after sending their game, runs by itself, and never runs twice at once. Every Stockfish wait has a timeout; a broken worker is replaced and the game retried once.
2. **Learning.** Mistakes are explained from the engine's own line and the board, with a move-by-move replay. Five more tactics, each named only when the line proves it. Filters and "Practice these" everywhere; weak spots show their sample size.
3. **Long-term improvement.** "Are you improving?" (last 10 vs 10 before, same time control and depth, verdict only beyond noise), the Openings page, deja vu details ("reached in 14 games, mistakes in 6"), and six training sessions with summaries.
4. **Polish.** A phone layout, accessibility fixes, dark theme, backup export/import, clear notes on what is local and what syncs. A board-click bug found through a CI trace.

## Plan v3 (December 25)

Haseeb asked what else to improve. The app ran with the public games of two real players first, and [plan-v3.md](archive/plan-v3.md) ranks what came out of it. All six steps are live (D-520 to D-528, learn notes 100 to 105):

1. **Win it back:** play on from where a won game got away, against Stockfish. Games like that cost the two players 2.4 and 4.0 points in every 20 games.
2. **Deja vu for all games:** the engine first checks only the positions that come back, about 1 in 50. Minutes instead of hours.
3. **A faster analysis:** a quick look at every position, a close one only where the win chance changes.
4. **Puzzles from recent games first.**
5. **New games by themselves** when the app opens, after one question.
6. **A drill for every opening mistake** you repeat, with the same numbers as Deja vu.

Then the app got all 4,881 of Haseeb's own games. Deja vu counted one mistake many times, froze when it opened, and didn't open at all during an analysis. The tests had not seen it, because they use a few games. D-529 to D-534 and learn note 106 tell what was wrong and how it was measured.

## Hardest problems

1. **Making analysis fast enough.** One engine at depth 14 would take about 27 minutes for 100 games. Games are independent, so a pool of workers (cores minus one) splits the work. Measuring first (about 200 ms per position) made the choice of depth a calculation instead of a guess. docs/learn/06.
2. **Deciding what counts as a mistake.** Raw centipawns lie: losing 300 centipawns when you're already a rook up changes nothing. Converting to win probability and skipping decided positions fixed that. docs/learn/05, decisions D-010 and D-011.
3. **The puzzle order rule.** "No two puzzles from the same game within 10" looks easy, but a greedy pick fails near the end of the list when one game has many puzzles left. The fix looks ahead and places the most constrained game first. docs/learn/08.
4. **Accepting more than one right answer.** The test is "does this move keep the result": same outcome bucket and less than a mistake's drop. That needs the engine again while the user waits, at a lower depth. Decision D-017.
5. **A race condition in plain JavaScript.** `total += await work()` reads `total` before the await, so parallel loops overwrote each other. The same lost-update bug as in databases, in single-threaded code. See "Bugs worth telling" in the interview questions.
6. **Testing around Chess.com.** Its bot protection blocks headless browsers, so the benchmark and the end-to-end tests replay saved responses.
7. **Rate limits behind a proxy.** Every request reached the API from Cloudflare's address, so all users would have shared one login limit. Solved with a client IP header that the API trusts only with a shared secret. Decision D-024.

## Known limitations

- Puzzles are at most 5 moves long (a mate up to 4). Puzzle difficulty is an estimate, not calibrated from many players.
- Tactic labels need the engine line as proof (D-065), so they rarely mislabel, but some mistakes have no label.
- Analysis uses the lite Stockfish network, at depth 14 around the moves that matter and depth 11 elsewhere (D-524). It is strong, but not as strong as a full server engine. It misses about 1 real mistake in 5, all of them close to the limit ([accuracy-check.md](accuracy-check.md)).
- If you solve puzzles on two devices without a connection, the puzzle rating counts those of one device only. XP, the streak and the review dates count all of them (D-629).
- The moves of the games don't sync. A new device gets them from Chess.com with one press (D-630), and finds them analyzed (D-612).
- The API runs as a Vercel function, so the first request on a new instance waits a second or two while it starts (D-031).
- Only Chess.com is supported. Lichess, lessons and mobile were out of scope, but the import and core are written so a second source could be added beside `chesscom.ts`.
- The Buy me a coffee link is hidden until it has an address.

## Suggested study order

Each step builds on the one before. Read the learn note, then the files it lists, then try its exercises.

1. **Setup**: learn notes 01 (monorepo), 02 (TypeScript and tooling), 03 (CI). Run `pnpm check` and read the output.
2. **Core chess logic**: 05 (mistake classifier), then 07 (motifs). Run the core tests and break one on purpose.
3. **Getting data**: 04 (Chess.com import), especially the rate limiter and dependency injection.
4. **The engine**: 06 (Stockfish worker). Open dev tools and watch the workers while analysis runs.
5. **Training**: 08 (puzzles and spaced repetition), then 12 (deja vu).
6. **The server**: 09 (database and migrations), 10 (sessions and auth), 11 (sync), then 118 (sync in pictures).
7. **Plan v2**: 15 (sharper training), then 16 (gamification).
8. **Quality and shipping**: 13 (testing), 14 (deployment), 117 (migrations when you deploy).
9. **The Dec 17 audit**: 29 (puzzle correctness), 30 (data safety), 31 (tactics and recovery), 32 (clock report), 33 (performance), 61 (opening without internet). Each one starts from a real bug or gap, so read the decision first (D-057 to D-070), then the test that reproduces it.
10. **The Dec 22 improvements**: 36 (puzzle feedback and reviews), with docs/archive/improvement-report.md for how the problems were found.
11. **The better game review**: 38 (comments from the board, counting material, learn from your mistakes).
12. **Measuring progress**: 85 (are you improving?), with docs/archive/progress-review.md for the numbers. A good exercise in telling a real change from luck.
13. **Plan v3**: 100 (Deja vu for all games), 101 (one function for two pages), 102 (a quick look first), 103 (win it back), 104 (fresh mistakes first), 105 (new games by themselves), 106 (quick with thousands of games). Read docs/archive/plan-v3.md before them. It shows how the order came from measuring.
14. **Movetrace as an app**: 120 (installing the site on a computer or phone), after 61. Then 121 (an analysis that survives a locked phone) and 122 (engine results on every device). 123 opens a shared game, and 124 sends a daily reminder to a closed app.
15. **Improving what is there**: 126 (show the last answer first), 127 (a small screen), 128 (results on every device), 129 (a second device), 130 (reading 5,000 games in a second), 131 (the player goes first) and 136 (marking brilliant moves). Read docs/archive/site-and-app-review.md before them. It ranks what we found and says what we left alone.
16. **Review**: explain each entry of docs/top-decisions.md in your own words, then answer docs/interview-questions.md out loud without looking, and check against the code.
