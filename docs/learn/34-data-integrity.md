# 34. Data that stays true: imports, clocks, XP and ratings

Decisions D-071 to D-076. This note is about one idea: data that is _derived_ from other data (an analysis from a PGN, a clock range from a comment, XP from a puzzle) must change when its source changes, and must _not_ change when an unrelated table changes.

## What it does

1. **Backup import never mixes analyses.** A game's analysis and its mistakes come from one engine run on one PGN. If a backup replaces the PGN, the old analysis and mistakes go too (D-071).
2. **Clock readings stay on their move.** A missing `[%clk]` comment no longer shifts every later reading onto the wrong move (D-072).
3. **Opening highlights follow the filters.** Best, worst and earliest-error highlights use the same colour and time control as the table (D-073).
4. **XP history is frozen.** Each attempt records its puzzle's kind, length, help and difficulty, so a reanalysis can't change old XP (D-074).
5. **Old puzzle ratings move to the new scale once** (D-075).
6. **The benchmark names the right laptop** and now prints the CPU itself (D-076).

## How it works, step by step

**1. Import (apps/web/src/settings/backup.ts, `writeImport`)**

1. Compare each game in the file with the one here. Different PGN = "changed".
2. In "replace" mode, a changed game (or any game whose analysis the file brings) is _reset_: its mistakes here are read, attempts on them are stamped (step 4 below), then the analysis and mistakes are deleted and the file's are written.
3. A review stays unless its puzzle id now points at a different position (`samePuzzle` compares the FEN and the move played).
4. In "add" mode the game here wins, so the file's analysis, mistakes and reviews for a changed game are skipped.
5. The reset game is queued for sync with `mistakesComplete: true`, so the server archives the old mistakes even though the game has no analysis now (`sendGames` in sync.ts).
6. All of it is one Dexie transaction. A test makes the last write fail and checks nothing changed.

**2. Clocks (packages/core/src/game.ts, `readClocks`)**

1. Walk the PGN text one token at a time. Skip tag pairs `[...]`, variations `(...)`, NAGs `$1` and results.
2. Any other token is a move: push `null` for it.
3. A comment `{...}` or `; ...` belongs to the last move. If it holds `[%clk h:mm:ss]`, fill that move's slot.
4. Check each move number: "12." must come when 22 plies are done, "12..." when 23 are. If not, set `problem`. Two different clocks on one move, or a clock before the first move, also set `problem`.
5. `clockReport` skips games with a `problem`, counts readings per ply, and reads each error's clock at its own ply. Database version 6 recomputes stored `clockSeconds` the same way.

**3. Openings (packages/core/src/opening-insights.ts)**

`openingHighlights(games, { color, timeClass })` filters exactly like `openingReport`. The page computes both from one `opts` object.

**4. XP (packages/core/src/gamification.ts, apps/web/src/account/attempt-stamps.ts)**

1. `recordAttempt` saves `kind`, `length`, `usedHelp` and `puzzleRating` on the attempt.
2. `attemptInfo` reads those first, then the current puzzle, then the fallback (a one-move mistake).
3. `stampAttempts` fills the fields on older attempts while their mistake still exists: database version 7, before `analyzeGame` deletes a game's mistakes, after a backup import, after a restore from the server.
4. A stamped attempt is queued again. The server's insert uses `ON CONFLICT ... DO UPDATE SET kind = coalesce(kind, excluded.kind)`: it fills empty fields and never changes a filled one.
5. The first-try bonus goes to the earliest attempt by time, so every device agrees.

**5. Ratings (packages/core/src/rating.ts `migrateOldRating`, apps/web/src/puzzles/puzzles.ts `migratePuzzleRating`)**

1. A rating with neither `seededFrom` nor `migration` is from before D-058.
2. Collect each puzzle's first attempt with its difficulty: the recorded `puzzleRating`, else today's estimate from its mistake, else unknown.
3. 80% or more known: start from the game ratings and rate each known first attempt again. Otherwise keep the old value and widen its deviation to 250.
4. Save it with `migration` (method, old value, counts). From then on it is "current scale" and never recomputed.

## Files to read, in order

1. `packages/core/src/game.ts` (`readClocks`) and `packages/core/test/game.test.ts`
2. `packages/core/src/clock-report.ts` and its test
3. `apps/web/src/settings/backup.ts` (`writeImport`) and the "stale analysis" tests in `apps/web/test/backup.test.ts`
4. `packages/core/src/gamification.ts` (`attemptInfo`, `progressOf`), `apps/web/src/account/attempt-stamps.ts`, `apps/web/test/xp-history.test.ts`
5. `apps/api/src/routes/sync.ts` (`stampFill`) and `apps/api/drizzle/0006_attempt_puzzle_stamps.sql`
6. `packages/core/src/rating.ts` (`migrateOldRating`) and `apps/web/src/puzzles/puzzles.ts` (`migratePuzzleRating`)

## What happens behind the scenes

- Dexie `version(n).upgrade()` runs once per browser, the first time the new code opens the database. Versions 6 and 7 rewrite rows in place.
- A Dexie transaction called inside another one on the same tables joins it. `migratePuzzleRating` relies on that.
- Drizzle's `onConflictDoUpdate` becomes `INSERT ... ON CONFLICT (user_id, mistake_id, attempted_at) DO UPDATE`.

## Common mistakes

- Reading a list by index when it only holds the items that were found (the old `parseClocks`).
- Computing numerator and denominator from different data (old mistakes' `clockSeconds` against fresh PGN readings).
- Deriving history from a table that changes (XP from the current mistakes).
- A "migration" that runs on every read and is never saved: it changes whenever its inputs change.

## Try this

- Delete the `numberCheck` call in `readClocks` and run `pnpm --filter @movetrace/core test`. Which test fails, and why?
- In `progressOf`, sort the attempts newest first. Which XP test catches it?
- Change `REPLAY_MIN_COVERAGE` to 0.5. Which migration test changes its method?
