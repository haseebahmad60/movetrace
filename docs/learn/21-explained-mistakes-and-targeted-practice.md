# 21. Explained mistakes, tactics from engine lines, and targeted practice

Phase 2 of the Dec 2026 brief. Decisions D-040 and D-041.

## What it does

- Choosing a mistake on the Mistakes page shows **why** it was wrong in plain sentences, and a board where you can step through **your move and the punishment**, or **the better line**. Arrow keys step, Home goes back to the start.
- Five new tactic labels: pin, skewer, discovered attack, removing the defender, deflection. They only appear when the engine's line proves them.
- Filters on the Mistakes page (tactic, phase, kind, opening, under a minute on the clock), and a **Practice these** button that opens puzzles with exactly those mistakes.
- **Weak spots** say how many mistakes each claim rests on, how costly they were, and how much to trust it, and each has its own practice button.

## How it works, step by step

1. **Lines.** `parseInfo` (core, `uci.ts`) now returns the whole principal variation. `Engine.analyze` keeps up to 8 moves of it. `findMistakes` stores `bestLine` (from the position before your move) and `refutationLine` (from the position after it).
2. **Measuring a line.** `lineOutcome(fen, line)` in `tactics.ts` plays the line with chess.js and returns the material swing for the side to move, whether it ends in mate, and where it captured.
3. **Tactics.** Each detector checks geometry first, then proof:
   - `isPin`: the first move puts a bishop, rook or queen on a line with a victim piece in front of a bigger one (or the king), and later the line captures the front piece.
   - `isSkewer`: the same line, but the front piece is the bigger one (or the king) and the line later captures the piece behind.
   - `isDiscoveredAttack`: the moved piece uncovers a slider that now hits a knight-or-better (or the king), and the line wins 2+ points or mates.
   - `isRemovingTheDefender`: the first move captures the only defender of another piece, which the line captures later.
   - `isDeflection`: a check or capture forces a defender to move away from a square, and the next attacking move lands there.
4. **Explaining.** `explainMistake` builds the sentences: the win-chance drop, what the reply takes (and if it was undefended), the material result of the line, the tactics, what the better move achieves, and the clock if it was under a minute.
5. **Old mistakes.** `ensureLines` in `apps/web/src/puzzles/explain.ts` runs Stockfish on the two positions the first time you open an old mistake, saves the lines, adds any proven tactics, and queues the game for sync.
6. **Filters.** `MistakeFilter` (core, `filters.ts`) with `matchesFilter`, `filterToParams` and `filterFromParams`. The Mistakes page keeps the filter in the address; the Puzzles page reads the same parameters.
7. **Weak spots.** `mistakeInsights` makes one insight per tactic with 3+ examples, the worst phase, time pressure, blunders and missed wins. Each has `count`, `total`, `avgDrop`, `reliability` and `filter`, sorted by `rankScore`.

## Files to read, in this order

1. `packages/core/src/tactics.ts` and `packages/core/test/tactics.test.ts` (each test is a small position you can set up on a board)
2. `packages/core/src/explain.ts` and its test
3. `packages/core/src/filters.ts`, `packages/core/src/insights.ts`
4. `apps/web/src/puzzles/explain.ts`, `apps/web/src/mistakes/MistakeDetail.tsx`
5. `apps/web/src/mistakes/MistakesPage.tsx`, `apps/web/src/progress/WeakSpots.tsx`, `apps/web/src/puzzles/puzzle-queue.ts` (`loadPuzzleQueue`)

## Behind the scenes

- The line is the engine's guess at best play for both sides. If you would have played differently, the result could differ; that's why sentences say "in the engine's line".
- "Points of material" uses the usual values: pawn 1, knight and bishop 3, rook 5, queen 9.
- The best line always starts with the stored best move. If a fresh search prefers another move, `ensureLines` searches after the stored move instead, so the replay matches the puzzle answer.
- Motif tags in the database are a lookup table (`tags`) joined through `mistake_tags`. New tags are added by migration 0004 with `ON CONFLICT DO NOTHING`, so running it twice is harmless.

## Common mistakes

- Naming a tactic from geometry alone. A bishop "pinning" a knight that is defended twice wins nothing; it isn't a tactic worth a label.
- Using `URLSearchParams` in core: core has no DOM types. `filterFromParams` takes anything with a `get` method.
- A `useMemo` keyed on an object made fresh every render recomputes every render. The App keys the filter on the query string.

## Try this

1. In `tactics.test.ts`, set up a knight fork that also wins material. Does `lineMotifs` call it a fork? (Hint: forks are found by `isFork` in `motifs.ts`, not by `lineMotifs`.)
2. Change `rankScore` to ignore the number of examples. Which insight test fails, and why is that a bad ranking?
3. Open a mistake whose line wins no material. What does the explanation say, and why not more?
