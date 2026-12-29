# 25. Game review

Decision D-051.

## What it does

Open any analyzed game from Games → Review. You get:

- A table with both players' accuracy and how many of their moves were best, good, the only legal move, inaccuracies, mistakes, blunders and missed wins.
- An eval graph of White's winning chance over the whole game. Errors are colored dots. Click the graph to jump to that moment.
- Key moments: buttons for the five worst errors.
- The board with the live engine (eval bar and best line), step-through buttons and arrow keys, and a move list with ?!, ? and ?? marks.
- For each error, the same explanation as on the Mistakes page, and the better line in notation. For the opponent's errors the sentences say "they" instead of "you".

## How it works, step by step

1. `ReviewPage` loads the game, its stored analysis and its stored mistakes from IndexedDB.
2. `pliesFromPgn` turns the PGN into moves. `reviewGame(plies, positions)` in `packages/core/src/review.ts` labels each move:
   - one legal move → "Only legal move"
   - `classifyMove` says blunder, mistake or missed win → that label (same rule as the Mistakes page)
   - played the engine's best move → "Best"
   - lost 10+ points of win chance, and the game wasn't already decided → "Inaccuracy"
   - otherwise "Good"
3. Accuracy comes from `gameAccuracy`, the same Lichess formula as the Games page.
4. Key moments: errors sorted by severity, then by how much they cost, top five, back in game order.
5. The graph is a hand-written SVG polygon: x is the move number, y is White's win chance.

## Files to read, in this order

1. `packages/core/src/review.ts` and `packages/core/test/review.test.ts`
2. `apps/web/src/review/ReviewPage.tsx` (`Summary`, `EvalGraph`, `MoveNote`, `MoveList`)
3. The review steps in `e2e/train.spec.ts`

## Behind the scenes

- Nothing is analyzed again. The review uses the positions stored when the game was analyzed, which is why it opens instantly.
- Clicking the graph: the click's x position, divided by the graph's width, times the number of moves, gives the move.
- `aboutOpponent` rewrites "you", "your" and "You had" so the explanation fits the opponent's moves.

## Common mistakes

- Using a different rule for errors here than on the Mistakes page. The two pages would then disagree about the same move.
- Labeling a move "only good move" without knowing the second-best move. We don't store it, so we don't show that label.

## Try this

- Add a filter to show only one player's errors in the move list.
- Store MultiPV 2 during analysis and add an "only good move" label. (Puzzles have it since D-550, see note 108.)
- Let the player flip the board to the opponent's side.
