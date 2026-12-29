# 28. Opening insights and the Games list

Haseeb asked for two things: show the number of moves on the Games list instead of blunders, and make the Openings page more useful, learning from Lichess. Decision D-056.

## What it does

- **Games list**: each game now shows its opening and its number of moves. The blunder and error columns are gone. The Review button covers a game's mistakes, and the Mistakes page lists them all.
- **Openings page**:
  - **Highlights**: three cards at the top. Your best opening, the one that needs work, and the one where your first error comes earliest. Each needs at least 5 games, because fewer is noise.
  - **Performance rating** for each opening: the rating your results in it were worth.
  - In the detail panel: **the move where your first error usually comes**, and how often it comes before move 15. Also **the variations** you play inside the opening, with your score in each.
  - **Your opening explorer**: a board with the moves from your own games. Click a move to follow it. Each move shows how often it was played and a win / draw / loss bar, like the bars in Lichess's explorer.

## How it works, step by step

1. `pgnSans(pgn)` in `packages/core/src/opening.ts` reads the moves straight from the PGN text. It removes the headers, the `{clock comments}`, the `(variations)`, the move numbers and the result, and what's left are the SAN moves. This is far faster than replaying hundreds of games with chess.js. `moveCount` is half the number of moves, rounded up.
2. `openingVariation(pgn)` reads the full name from Chess.com's `ECOUrl`, for example "Sicilian Defense Najdorf Variation".
3. `loadGameStats` in `apps/web/src/progress/stats.ts` now also stores the first 24 moves (`sans`), the ratings, the variation, and `firstErrorPly` (the earliest mistake in the game).
4. `packages/core/src/opening-insights.ts`:
   - `openingTree(games, color, path)` keeps the games whose moves start with `path` and groups them by the next move.
   - `performanceRating` = average opponent rating + 400 × (wins − losses) / games. This is the usual linear estimate.
   - `firstErrors` takes the median move of the first error. The median ignores one wild game, unlike an average.
   - `variations` and `openingHighlights` group and rank.
5. `OpeningsPage.tsx` draws the highlights, the table, the detail panel and the `Explorer` with a read-only `Board`.

## Files to read, in order

1. `packages/core/src/opening.ts` (`pgnSans`, `moveCount`, `openingVariation`)
2. `packages/core/src/opening-insights.ts`
3. `packages/core/test/opening-insights.test.ts`
4. `apps/web/src/progress/stats.ts`, then `apps/web/src/openings/OpeningsPage.tsx`

## Common mistakes

- Reading `59.` inside a clock comment `[%clk 0:00:59.9]` as move 59. That's why comments are removed first.
- Mixing up whose move it is in the tree. When the path length is even it's White's turn, so the move is "yours" only if you play White.
- Trusting a 100% score from 1 game. The highlights need 5 games, and the table marks reliability.

## Try this

- Change `OPENING_PLIES` to 40 so the explorer goes deeper.
- Add an "opponent's rating" column to the explorer.
- Mark explorer moves where you score below 40% in 5 or more games as "consider a different move".
