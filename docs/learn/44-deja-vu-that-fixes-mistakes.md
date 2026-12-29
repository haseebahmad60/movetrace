# 44. Deja vu that fixes mistakes

Decisions D-130 to D-133, D-160 and D-534. Note 55 adds mistakes in nearly the same position, and note 100 games that aren't analyzed. Read note 12 first for position keys.

## What it does

The page finds positions you reach again and again, and puts the ones that cost you the most at the top. For each one it shows your usual moves, the better move, a drill, and whether your later games went right.

## How it works, step by step

1. **Facts per game.** `loadDejaVu` reads each stored analysis and turns every score into your win chance. `moveDrops` then says how much each of your moves lost. The engine's own first choice always costs 0.
2. **Group by position.** `findSpots` keeps only positions where it is your move. One game counts once per position.
3. **Find slips.** A drop of 10 or more is a slip. All slips added up and divided by 100 are the points lost.
4. **Your habit.** Moves are grouped by name. The one whose slips cost the most is the habit (red arrow). A move that went wrong twice comes before a single accident. The move the analyses chose most often is the better move (green arrow).
5. **Status.** Visits are sorted by date. The page counts right moves since the last slip: 0 is "still going wrong", 1 or 2 is "getting better", 3 is "fixed".
6. **Merge.** `mergeLines` puts positions from mostly the same games under one entry.
7. **Drill.** `useDrill` asks for a move, checks it with `judgeMove`, and lets the engine answer with `nextStep`. These are the same functions the puzzles use.
8. **News.** `import-run.ts` saves which games an import added. `spotNews` looks for old slips in positions those games reached again.
9. **Phases.** The buttons All, Opening, Middlegame and Endgame call the same functions with less input. `findStructures` skips every move outside the phase, so a structure's points are only from that phase. A position has one phase, from `spotPhase`. `dejaVuLines` makes all four lists at once, because each button shows its count.

## Files to read, in this order

1. `packages/core/src/spots.ts`, then `packages/core/test/spots.test.ts`
2. `apps/web/src/dejavu/dejavu.ts`: `addEngineFacts`. Then `dejavu-lists.ts`: `dejaVuLines`, `loadImportNews`
3. `apps/web/src/dejavu/useDrill.ts`, then `Drill.tsx`
4. `apps/web/src/dejavu/drills.ts` and `latest-import.ts`
5. `apps/web/src/dejavu/DejaVuPage.tsx`
6. `e2e/dejavu.spec.ts`: the whole flow in a real browser

## Behind the scenes

- **`sameMove`** compares "Nxd4" with "f3d4" by looking at the board text. Using chess.js for thousands of moves would take seconds.
- **Why divide by 100:** losing 100% win chance turns a sure win into a sure loss. That is one full point.
- **Late engine answers:** `useDrill` raises a counter for each question. An answer with an old number is dropped.
- **Two tabs:** `saveDrillRound` reads and writes in one transaction, so no round is lost.
- **A bad move with a good score:** the cost comes from Stockfish, the score from your games. A move can lose 14 points of win chance and still score 63%, because opponents miss the answer. When both moves have 20 games, `resultsNote` in `text.ts` says so (D-534).
- **Work done once:** `compute` in `dejavu.ts` stores each game's pawn keys and phases. Four lists would otherwise read every board four times. With 2,000 games of 80 moves by either side, the three phase lists went from about 750 ms to about 80 ms.

## Common mistakes

- Sorting visits by import order. Old games can be imported later, so sort by the date played.
- Merging when one set of games is inside the other. A small branch with its own mistake would vanish.
- Expecting the phase counts to add up to All. The same pawns can be in the middlegame and the endgame.
- Calling a position fixed because a drill went well.

## Try this

1. Change `SAME_LINE` to 0.9 and run the tests. Which one fails, and why?
2. Change `FIXED_AFTER` to 2. What happens to the "Getting better" texts in `text.ts`?
3. Make the engine sometimes play its second-best answer in a drill. What would that teach that the current drill doesn't?
4. In `gamePhase`, let the opening last 15 moves instead of 12. Which tests fail, and which other pages change?
