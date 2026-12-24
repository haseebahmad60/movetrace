# 81. A deep scan for one game

Decisions D-370 to D-374. Read notes 06 (the Stockfish worker) and 26 (the game review) first.

## What it does

The normal scan looks 14 half-moves ahead. That is quick and right most of the time, but it misses about 1 real mistake in 5. In the review of a game you can ask for a deep scan. Long games have the link in the Games list too. It looks 18 half-moves ahead and shows you which verdicts changed.

## Why not scan everything deeper?

- **Time.** Each position takes about six times the work. For hundreds of games that is hours.
- **Fair stats.** A deeper scan finds more mistakes. If only some games had it, those games would look worse than the others.

Lichess does the same. An analysis you ask for gets 1 million nodes a position. Its Tutor, which reads many games, gets 100,000.

## How it works, step by step

1. You press the button. `startDeepScan` in `engine/deep.ts` saves "running" in a variable of the module and tells every component that listens.
2. `analyzeDeep` in `engine/review.ts` gives the positions to several engines. It shares `searchGame` with the normal review. Only the settings differ (`DEEP_SCAN`). A game started from the Games list may have no normal review scan yet. Then that one runs first, and it counts as the game's analysis (note 91).
3. Each engine gets `go depth 18 nodes 3000000`. It stops at whichever comes first. About 1 position in 100 reaches the node limit.
4. The result goes in the field `deep` of the game's row in `gameReviews`.
5. The review page watches that row with `useLiveQuery` and offers "Show it".
6. `reviewGame` builds the review from the deep positions. `changedVerdicts` compares it with the normal one.

## Files to read, in this order

1. `apps/web/src/engine/settings.ts`: `DEEP_SCAN`
2. `apps/web/src/engine/review.ts`: `searchGame`, then `analyzeDeep`
3. `apps/web/src/engine/deep.ts`
4. `packages/core/src/review.ts`: `changedVerdicts`
5. `apps/web/src/components/review/DeepScan.tsx`: the bar in every view, and the result on the summary
6. `apps/web/src/components/DeepScanLink.tsx`: the link in the Games list, and what counts as a long game
7. `apps/web/test/review.test.ts` and `e2e/deep-scan.spec.ts`

## Behind the scenes

- **How was the depth chosen?** An engine always searches depth 1, then 2, then 3. So one run to depth 20 also shows what it thought at 14, 16 and 18. We compared each answer with a stronger engine. The table is in accuracy-check.md.
- **When does a new field need a database version?** Dexie only needs to know about indexes. The field `deep` came without a new version, and old rows just don't have it. The Games list then needed to know which games have a deep scan. Reading every row would load megabytes of engine lines. So version 9 adds an index on `deep.depth`, and `deepScannedGames` reads only the keys of that index. Rows without `deep` are not in it.
- **Why `update` and not `put`?** If you delete the game during the scan, `update` finds no row and does nothing. `put` would bring a row back for a game that is gone.

- **Why can two scans of the same game differ a little?** The engine remembers positions it has seen, and which engine gets which position depends on timing. So close calls can fall on either side of a limit.

## Common mistakes

- Saving deep results in `analyses`. The stats would then mix two kinds of scan.
- Thinking deeper means perfect. It is still the small engine. It finds more, but is not more often right about a move it flags.

## Try this

1. Set the depth in `DEEP_SCAN` to 15 and scan a game again. How many verdicts change now?
2. In `ReviewPage.tsx`, remove the `key` on `ReviewReport`. Open "Learn from your mistakes", switch the scan, and see what goes wrong.
3. Start a scan and close the tab after half of it. Open the game again. Where does it start, and why?
