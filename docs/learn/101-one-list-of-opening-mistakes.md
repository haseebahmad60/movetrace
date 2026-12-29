# 101. One list of opening mistakes

Decision D-523. Read notes 39 (the Openings page), 44 (Deja vu) and 100 first.

## What it does

The Openings page lists the mistakes you repeat in the first 12 moves. Each one says what it cost you in points, and each one has "Drill it". The drill is the one of Deja vu: play the position against Stockfish until you get it right three times in a row.

The numbers are the same as on the Deja vu page, because both pages ask the same function.

## Why it changed

Two pages had two ways to find "a mistake you repeat". The Openings page looked for a move that loses 5 points or more on average. Deja vu looks for moves that lose 10 or more. So one page said "-12% in 3 games", the other one "-1.0 points, 7 of 15 games", and both meant the same bishop move.

Most entries on the Openings page also had nothing to press. You could read about the mistake, but not practice it.

## How it works, step by step

1. `openingMistakes` asks `findSpots` for the mistakes you made twice or more, like Deja vu does.
2. Then it looks at every other position from the first 12 moves. `habitSpot` checks if you keep playing a move there that loses at least 5 points on average.
3. If so, it makes a normal spot of it. The only difference: each game with that move is marked as going wrong (`slip: true`), although one such loss is too small to be a slip.
4. Fixed ones are left out, the rest is sorted by cost.
5. "Drill it" opens `#/dejavu?drill=<position>`. Deja vu looks for the position in its own list. When it isn't there, `spotAt` makes the habit's spot again.

## Files to read, in this order

1. `packages/core/src/opening-mistakes.ts` and its test
2. `packages/core/src/spots.ts`: `SpotVisit.slip`, `visitsByKey`, `makeSpot`
3. `apps/web/src/data/heavy-jobs.ts`: `openingMistakesJob`
4. `apps/web/src/openings/OpeningInsights.tsx`: `RepeatedMistake`
5. `apps/web/src/dejavu/DejaVuPage.tsx`: `linked`

## Behind the scenes

- **Why a flag and not a second limit?** Before, every place asked "is the loss 10 or more?". A second limit would have needed a second question in ten places. Now one place decides what went wrong, and the others read `visit.slip`.
- **Why is the engine's own move left out?** Two searches of the same position can differ by a few points. Then the best move seems to lose 5 points to itself.
- **Why one list for each time control?** With the filter on "Blitz", only blitz games count. A mistake made once in blitz and once in rapid is then no repeat. The page can't work that out from the finished list, so the worker makes all lists at once.

## Common mistakes

- Two functions for one idea. They drift apart, and the user sees two answers.
- Showing an average without the number of games. A 6% loss sounds like nothing, until you see that it happened 11 times.

## Try this

1. Set `HABIT_DROP` to 3. How many new entries does the page show? Would you change your openings for them?
2. In `habitSpot`, remove the line with `sameMove`. Which test fails, and why is that entry wrong?
