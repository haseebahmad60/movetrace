# 15. Sharper training: multi-move puzzles, deja vu puzzles, insights

> Changed later: the rule for a right answer and the weak spots are now in [note 51](51-honest-numbers-and-recovery.md).

> The puzzle length rule described here was replaced: see note 50 (D-170).

## What it does

Three upgrades to the core feature (plan-v2, phase E):

1. **Multi-move puzzles.** When the best move left you clearly winning, the puzzle doesn't stop after one move. The engine plays your opponent's best reply and you keep going, up to 3 moves.
2. **Deja vu puzzles.** Mistakes made in a position or pawn structure you keep reaching come up twice as often and carry a "Deja vu" label. The Deja vu page has a "Practice" button for one pattern.
3. **Weak-spot insights.** The Mistakes page opens with a few sentences like "75% of your blunders and missed wins happen in the endgame."

## How it works, step by step

### Multi-move puzzles

1. `puzzleLength(bestWin)` in `packages/core/src/puzzles.ts` decides the length: 85% or more gives 3 moves, 70% or more gives 2, otherwise 1. It's set on every puzzle in `puzzleFromMistake`.
2. The Puzzles page keeps a `LineStep`: the current position, the ply (so we know whose move it is) and the engine's best move there. The first step comes straight from the mistake.
3. You move. `isCorrect(puzzle, step, uci)` in `apps/web/src/puzzles/puzzles.ts` accepts the best move at once. Otherwise it asks the engine (depth 12) for the eval after your move and calls `keepsResult` from core, always against the puzzle's starting win chance.
4. Wrong: the attempt is saved as failed, and the arrow shows the best move.
5. Right, and more moves to go: `nextStep` plays your move, asks the engine for the opponent's reply, plays it, and asks the engine for your best move in the new position. The page shows "Good. Your opponent replies..." meanwhile.
6. After the last move, or if the game ends early (mate), the attempt is saved as solved.

### Deja vu puzzles

1. `loadDejaVu()` in `apps/web/src/dejavu/dejavu.ts` replays all games and finds repeated positions and structures (the code from learn note 12). The result is cached until the number of games or mistakes changes, because replaying 1,000 games takes a moment.
2. `loadPuzzleQueue` builds each mistake's two keys (`white|<position>` and `white|<structure>`) and checks them against the repeated patterns.
3. `markDejaVu` in core doubles the weight of matching puzzles and sets `dejaVu: true`. The shuffle already picks heavier puzzles more often, so nothing else changes.
4. "Practice" on the Deja vu page sets a `focus` in `App.tsx`. The Puzzles page then loads only that pattern's puzzles, due or not.

### Insights

`mistakeInsights(mistakes)` in `packages/core/src/insights.ts` counts serious errors by phase, all mistakes by motif, and mistakes with under a minute on the clock. It turns the biggest counts into sentences and sorts them strongest first. With fewer than 5 mistakes it says nothing, because a percentage of 3 mistakes means very little.

## Files to read, in this order

1. `packages/core/src/puzzles.ts`: `puzzleLength`, `markDejaVu`, `keepsResult`
2. `packages/core/src/insights.ts` and its test
3. `apps/web/src/dejavu/dejavu.ts`
4. `apps/web/src/puzzles/puzzle-queue.ts`: `loadPuzzleQueue`, then `apps/web/src/puzzles/puzzles.ts`: `isCorrect`, `nextStep`
5. `apps/web/src/puzzles/PuzzlesPage.tsx`: the `Status` type is a small state machine
6. `e2e/train.spec.ts`: the loop that plays a line to the end

## Behind the scenes

- **Why judge every move against the starting win chance?** If the bar moved with each step, you could slowly let a win slip, one small inaccuracy at a time, and still pass.
- **Why not store the engine's whole line during analysis?** It would mean changing the analysis format and the worker. A stored line also rejects good alternatives. Asking the engine live costs about a second per puzzle and accepts any move that keeps the win (decision D-027).
- **A state machine** is a list of states and the moves between them. Here: solving → checking → (failed | solved | replying → solving). Drawing it out makes it obvious which buttons and board moves are allowed in each state.
- **Caching with a stamp.** The deja vu cache key is "games count : mistakes count". It's cheap to check, and it changes whenever new data arrives.

## Common mistakes

- Forgetting to add 2 to the ply between steps. `keepsResult` uses the ply to know whose win chance to read.
- Letting the player move while the engine is replying (the board only accepts moves in "solving").
- Showing insights from tiny samples.

## Try this

1. Change `puzzleLength` so every winning position (70%+) gets 3 moves. Which tests fail, and why?
2. Make the deja vu boost 3 instead of 2. How would you check the effect on the puzzle order? (Hint: the shuffle tests use a seeded random generator.)
3. Add an insight: "Most of your mistakes come in games you lost on time." What data would it need?
