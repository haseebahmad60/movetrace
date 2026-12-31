# 22. Trends, the opening report, deja vu stats and training sessions

Phase 3 of the Dec 2026 brief. Decisions D-042, D-043 and D-044. Since D-390 the rating answers "Are you improving?", and the comparison described here answers "Are your moves getting better?". Note 85 has the new part.

## What it does

- **Are your moves getting better?** (Progress page): your last games against the same number before them, per time control, with an honest verdict. Two charts show accuracy and blunders in each game.
- **Openings page**: what you play, how you score, your accuracy and errors, and the tactics you miss in each opening. One click takes you to those mistakes, puzzles, or deja vu positions.
- **Deja vu details**: "You have reached this pawn structure in 14 games and made mistakes in 6 of them." For exact positions it also spots the same wrong move played again, and has a "Practice this position" button.
- **Training sessions** on the Puzzles page: six short sessions with one purpose each, and a summary at the end with a suggestion for what to do next.

## How it works, step by step

1. **One row per game.** `loadGameStats` in `apps/web/src/progress/stats.ts` turns every game into a `GameStat`: time control, color, result, accuracy and engine depth (if analyzed), blunders, errors, the tactics of its mistakes, and the opening family.
2. **Trends.** `improvementReport(stats, timeClass)` in `packages/core/src/trends.ts`:
   - keeps analyzed games of that time control, then only those at the most common depth (`mainDepth`),
   - sorts newest first and takes the last games and as many before them (`windowFor` picks the size),
   - calls `compare` for each number. `compare` returns both means, both sample sizes and a verdict. It says "better" or "worse" only if the difference is more than 3 times its standard error (`CHANGE_SE`, it was 2 until D-391).
   - builds `series`: every game with its moving average, oldest first, for the charts.
3. **Charts.** `TrendChart` in `apps/web/src/progress/TrendChart.tsx` draws an SVG path by hand. "Show the numbers" opens a table with the same numbers.
4. **Openings.** `openingReport(stats, { color, timeClass })` groups by `color|opening` and counts results, averages over analyzed games only, and tallies tactics.
5. **Deja vu details.** `patternMistakes(key, refs)` in `packages/core/src/deja-vu.ts` counts the mistakes and the different games with a mistake at one pattern, and finds a move played as a mistake in 2+ games. `patternDetails` in `apps/web/src/dejavu/dejavu.ts` feeds it the filtered games.
6. **Sessions.** The cards (`SessionPicker` in `puzzles/TrainingSessions.tsx`) call `sessionChoices` in `puzzles.ts` for the counts. Clicking one goes to `#/puzzles?session=recent&recent=20` (for example). `loadPuzzleQueue` gets `limit: 15`, and for blunder recovery `worstFirst`. Each finished puzzle adds a `SessionResult`. `summarizeSession` and `recommendNext` (core, `session.ts`) build the end card. The daily review is as long as what is missing to today's goal (`dailyLength`, D-623). Before, it said "1 of 300" and nobody ever saw its end.
7. **New filter fields.** `MistakeFilter` gained `recent` (last N analyzed games) and `dejaVu` (mistake in a repeated position or structure). The facts they need come through `FilterContext`: `recentGameIds` and `isDejaVu`.

## Files to read, in this order

1. `packages/core/src/trends.ts` and `packages/core/test/trends.test.ts` (start with the `compare` tests)
2. `packages/core/src/opening-report.ts` and its test
3. `packages/core/src/session.ts` and `packages/core/test/session.test.ts`
4. `apps/web/src/progress/stats.ts` (`loadGameStats`)
5. `apps/web/src/progress/PlayTrend.tsx`, then `apps/web/src/openings/OpeningsPage.tsx`
6. `apps/web/src/puzzles/puzzle-queue.ts` (`puzzleContext`, `choose`, `loadPuzzleQueue`, `sessionChoices`)
7. `apps/web/src/puzzles/TrainingSessions.tsx` and the session parts of `apps/web/src/puzzles/PuzzlesPage.tsx`

## Behind the scenes

- Nothing new is stored. Trends, openings and session summaries are computed from games, analyses and mistakes that are already in IndexedDB. That is why no migration was needed.
- Why a multiple of the standard error? If two groups of 10 games come from the same skill level, their averages still differ by chance. The standard error of the difference measures how big that chance difference usually is. Beyond two of them, chance is an unlikely explanation (roughly the 95% rule of thumb). The page makes about ten comparisons at once, so it asks for three (note 85).
- Why one depth? Accuracy is computed from the engine's evaluations. A deeper search finds more problems, so the same game gets a slightly different accuracy at depth 12 and 14.
- A session's attempts go through the same `recordAttempt` as normal puzzles, so the review schedule, XP and sync are unchanged.

## Common mistakes

- Comparing an average from 3 games with one from 10. `compare` refuses to give a verdict below 10 on either side.
- Counting unanalyzed games in accuracy averages. `openingReport` uses `analyzed` for accuracy and errors, and all games for W/D/L.
- Moving the board while the user is clicking. The session cards render straight away with "Counting..." so nothing jumps when the counts arrive, and they sit below the board.

## Try this

- Change `WINDOW` in `trends.ts` to 5. Which tests fail, and why is 5 games too few to trust?
- Set `CHANGE_SE` to 2 and run the core tests. Which one fails, and what does it protect?
- Add color to `MistakeFilter` so the Openings links can keep "as White" or "as Black".
- Make `recommendNext` suggest the time-pressure session when most misses took longer than 30 seconds.
