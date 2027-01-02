# 142. What Deja vu shows, and in which order

Decisions D-657 to D-659. Read the notes on Deja vu spots first (D-130, D-230).

## What it does

- Small slips of the first 5 moves are only on the Openings page.
- The mistake that matters most comes first, not the most common one.
- "Tactics" groups mistakes from move 9 on by what went wrong.

## Why the first moves filled the page

Every game goes through the first moves, so these positions repeat most. The old order added up the loss of all games. A slip of 14 points in 97 games is 13.9 points. A blunder of 45 points in 3 games is 1.4. The sum answers "where did I lose most in all?", but the player asks "what should I work on?".

After move 8 nearly every position is new. So no rule about positions can find later mistakes. We need another way to say "the same": the same tactic.

## How it works

1. `findSpots` finds the repeated mistakes, as before. `weightOf` gives each one a weight: loss each time, how often (up to 5), how long ago, and your own results.
2. `repeatedSpots` leaves out what `isEarlyTrifle` says. `allSpots` keeps everything, for links from the Openings page.
3. `dejaVuLines` sorts with `byWork`, then `mergeLines` makes one entry per line of play.
4. `sameKind` takes the saved mistakes from move 9 on and groups them by `motifs`.
5. `KindView` shows one group, position by position.

## Files to read, in order

1. `packages/core/src/spots.ts`: `isEarlyTrifle`, `weightOf`, `byWork`
2. `packages/core/src/same-kind.ts`
3. `apps/web/src/dejavu/dejavu-lists.ts`
4. `apps/web/src/dejavu/KindView.tsx`

## Behind the scenes

The sums run in the worker. The page gets at most 30 positions for each tactic, not every mistake.

## Common mistakes

- Filtering in `allSpots`. Then a link from the Openings page opens nothing.
- Comparing the count of a group with all games. Only analyzed games can have mistakes, so the text says "of your 150 analyzed games".

## Try this

1. Set `ENOUGH_TIMES` to 1 and open the demo. Which entry is first now, and is that better?
2. Set `HURTS_SCORE` to 0. Which entry disappears from the demo?
3. Group by phase and tactic together in `sameKind`. How many groups are left?
