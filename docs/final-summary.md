# Final summary

Written when the MVP was finished (December 2026). Read this first, then follow the study order at the end.

## What was built

Movetrace is a chess trainer built around your own games. It imports Chess.com games, runs Stockfish on every position in your browser, and finds the moves that cost you the most. Those moves become puzzles that come back on a spaced-repetition schedule. The deja vu view shows the positions and pawn structures you keep reaching, with your score in them. An optional account syncs mistakes and puzzle progress between devices.

All seven MVP items from CLAUDE.md are done. The numbers at the end:

- 111 unit tests in core, 26 API tests, 4 end-to-end tests. All run in CI on every push.
- 100 rapid games analyzed in 12.6 minutes on a 4-core laptop (the limit was 15).
- 25 recorded decisions, 14 learn notes, 88 glossary terms, 51 interview questions.

## How it fits together

There are three packages, and the split follows one rule: chess logic has no idea where it runs.

- **packages/core** is pure TypeScript. FEN keys, win probability, the mistake classifier, motifs, puzzles, the scheduler and deja vu all live here. No browser, no server, no database. That's why it has most of the tests and why both apps can use it.
- **apps/web** does the heavy lifting. It fetches games from Chess.com one request at a time, runs a pool of Stockfish workers, and stores everything in IndexedDB. Every change that should reach the server also goes into a sync queue in the same transaction.
- **apps/api** is small on purpose. It handles accounts (argon2 hashes, hashed session tokens, httpOnly cookies), accepts batched uploads from the sync queue, and returns them on a new device. Postgres through Drizzle, with migrations in SQL files.

In production the browser only ever talks to one address. Cloudflare Pages serves the app and forwards `/api/*` to Render through a Pages Function. That keeps the session cookie first-party and makes the CSRF story simple: SameSite=Lax cookies plus an Origin check.

The full picture, with a diagram, is in the README.

## Hardest problems

1. **Making analysis fast enough.** One engine at depth 14 would take about 27 minutes for 100 games. Games are independent, so a pool of workers (cores minus one) splits the work. Measuring first (about 200 ms per position) made the choice of depth a calculation instead of a guess. docs/learn/06.
2. **Deciding what counts as a mistake.** Raw centipawns lie: losing 300 centipawns when you're already a rook up changes nothing. Converting to win probability and skipping decided positions fixed that. docs/learn/05, decisions D-010 and D-011.
3. **The puzzle order rule.** "No two puzzles from the same game within 10" looks easy, but a greedy pick fails near the end of the list when one game has many puzzles left. The fix looks ahead and places the most constrained game first. docs/learn/08.
4. **Accepting more than one right answer.** The test is "does this move keep the result": same outcome bucket and less than a mistake's drop. That needs the engine again while the user waits, at a lower depth. Decision D-017.
5. **A race condition in plain JavaScript.** `total += await work()` reads `total` before the await, so parallel loops overwrote each other. The same lost-update bug as in databases, in single-threaded code. See "Bugs worth telling" in the interview questions.
6. **Testing around Chess.com.** Its bot protection blocks headless browsers, so the benchmark and the end-to-end tests replay saved responses.
7. **Rate limits behind a proxy.** Every request reached the API from Cloudflare's address, so all users would have shared one login limit. Solved with a client IP header that the API trusts only with a shared secret. Decision D-024.

## Known limitations

- Puzzles are one move long, and promotions in puzzles always become a queen.
- Motif detection looks one move ahead, so it misses deeper tactics and sometimes mislabels.
- Analysis uses the lite Stockfish network at depth 14. It is strong, but not as strong as a full server engine.
- Only mistakes and progress sync. On a new device, deja vu and the Games page need a re-import.
- Render's free plan sleeps, so the first login after a quiet period waits up to a minute.
- Only Chess.com is supported. Lichess, lessons and mobile were out of scope, but the import and core are written so a second source could be added beside `chesscom.ts`.
- The Buy me a coffee link is still a placeholder.

## Suggested study order

Each step builds on the one before. Read the learn note, then the files it lists, then try its exercises.

1. **Setup**: learn notes 01 (monorepo), 02 (TypeScript and tooling), 03 (CI). Run `pnpm check` and read the output.
2. **Core chess logic**: 05 (mistake classifier), then 07 (motifs). Run the core tests and break one on purpose.
3. **Getting data**: 04 (Chess.com import), especially the rate limiter and dependency injection.
4. **The engine**: 06 (Stockfish worker). Open dev tools and watch the workers while analysis runs.
5. **Training**: 08 (puzzles and spaced repetition), then 12 (deja vu).
6. **The server**: 09 (database and migrations), 10 (sessions and auth), 11 (sync).
7. **Quality and shipping**: 13 (testing), 14 (deployment).
8. **Review**: read docs/decisions.md top to bottom, then answer docs/interview-questions.md out loud without looking, and check against the code.
