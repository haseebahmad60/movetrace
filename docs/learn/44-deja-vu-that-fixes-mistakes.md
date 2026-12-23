# 44. Deja vu that fixes mistakes

Decisions D-130 to D-133. Read note 12 first for position keys.

## What it does

The page finds positions you reach again and again, and puts the ones that cost you the most at the top. For each one it shows your usual moves, the better move, a drill, and whether your later games went right.

## How it works, step by step

1. **Facts per game.** `loadDejaVu` reads each stored analysis and turns every score into your win chance. `moveDrops` then says how much each of your moves lost. The engine's own first choice always costs 0.
2. **Group by position.** `findSpots` keeps only positions where it is your move. One game counts once per position.
3. **Find slips.** A drop of 10 or more is a slip. All slips added up and divided by 100 are the points lost.
4. **Your habit.** Moves are grouped by name. The one whose slips cost the most is the habit (red arrow). The move the analyses chose most often is the better move (green arrow).
5. **Status.** Visits are sorted by date. The page counts right moves since the last slip: 0 is "still going wrong", 1 or 2 is "getting better", 3 is "fixed".
6. **Merge.** `mergeLines` puts positions from mostly the same games under one entry.
7. **Drill.** `useDrill` asks for a move, checks it with `judgeMove`, and lets the engine answer with `nextStep`. These are the same functions the puzzles use.
8. **News.** `import-run.ts` saves which games an import added. `spotNews` looks for old slips in positions those games reached again.

## Files to read, in this order

1. `packages/core/src/spots.ts`, then `packages/core/test/spots.test.ts`
2. `apps/web/src/dejavu.ts`: `addEngineFacts`, `dejaVuLines`, `loadImportNews`
3. `apps/web/src/components/dejavu/useDrill.ts`, then `Drill.tsx`
4. `apps/web/src/drills.ts` and `latest-import.ts`
5. `apps/web/src/pages/DejaVuPage.tsx`
6. `e2e/dejavu.spec.ts`: the whole flow in a real browser

## Behind the scenes

- **`sameMove`** compares "Nxd4" with "f3d4" by looking at the board text. Using chess.js for thousands of moves would take seconds.
- **Why divide by 100:** losing 100% win chance turns a sure win into a sure loss. That is one full point.
- **Late engine answers:** `useDrill` raises a counter for each question. An answer with an old number is dropped.
- **Two tabs:** `saveDrillRound` reads and writes in one transaction, so no round is lost.

## Common mistakes

- Sorting visits by import order. Old games can be imported later, so sort by the date played.
- Merging when one set of games is inside the other. A small branch with its own mistake would vanish.
- Calling a position fixed because a drill went well.

## Try this

1. Change `SAME_LINE` to 0.9 and run the tests. Which one fails, and why?
2. Change `FIXED_AFTER` to 2. What happens to the "Getting better" texts in `text.ts`?
3. Make the engine sometimes play its second-best answer in a drill. What would that teach that the current drill doesn't?
