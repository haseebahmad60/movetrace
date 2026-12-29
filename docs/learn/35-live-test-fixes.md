# 35. Fixes from a live test: fitting the screen, one account at a time, more tactics

Decisions D-077 to D-080. Haseeb used the live site on a laptop and a phone with two Chess.com accounts and listed what got in the way. This note explains the fixes that teach something.

## What it does

1. **Boards fit the window.** On a laptop the review board, the player name under it and the engine line all stay on screen.
2. **No sideways scrolling.** Wide tables scroll inside their own box.
3. **One account at a time.** A select in the header limits stats, puzzles and reports to one account.
4. **More tactics named.** A fork or pin set up by a quiet move is found, and so is the tactic the better move had.
5. **Puzzles start like a game.** The opponent's last move is played on the board, then it's your turn.
6. **Typed moves.** Every board you can move on has a box: type `e4` or `Nf3` and press Enter.

## How it works, step by step

**1. Fitting the height (apps/web/src/board/Board.tsx, the `fitHeight` effect)**

1. CSS sets the board's width from the window's width, as before.
2. After the board is on screen, the effect measures where its top edge is on the page, and how much sits under it in its column (the nearest parent marked `data-board-column`; without one, the typing box in its own frame).
3. Room = window height - top - what's under it - 16px. It writes that into the CSS variable `--fit-h`, which is the frame's `max-width`. A square board as wide as the room is also as tall as the room.
4. A `ResizeObserver` on the column measures again when the engine line wraps or appears; a `resize` listener does it when the window changes.
5. Under 768px wide it removes the variable: a phone scrolls anyway, and the width is what limits the board.

**2. Sideways scrolling (apps/web/src/styles.css, `.table-scroll` and `.main`)**

The tables already sat in an `overflow-x: auto` box. The page still scrolled because of the screen-reader caption: it is `position: absolute`, and an absolute element is placed against its nearest _positioned_ ancestor, which was outside the scroll box. `position: relative` on the box keeps it inside. `.main` also gets `overflow-x: clip` as a safety net. `clip`, unlike `hidden`, doesn't make a scroll container, so `position: sticky` inside still works.

**3. The account filter (apps/web/src/data/scope.ts)**

1. `scopeAccount()` returns the chosen username or `''` for all. It is kept in `localStorage`.
2. `scopedGames()` uses the `account` index on games. `scopedMistakes()` takes that account's game ids, then `mistakes.where('gameId').anyOf(ids)`.
3. The loaders (stats.ts, puzzles.ts, reports.ts, dejavu.ts, the Mistakes page, the puzzle badge) call these instead of `db.games.toArray()`.
4. In App.tsx the page's `ErrorBoundary` has `key={page + account}`. A new key makes React throw the page away and mount a new one, so every `useLiveQuery` runs again with the new account. That is one line instead of adding the account to dozens of dependency lists.
5. Deja vu keeps a cache; its key now includes the account.

**4. Quiet-move tactics (packages/core/src/tactics.ts, `lineMotifs`)**

1. Each detector (`isPin`, `isLineFork`, ...) asks: does the _first_ move of this line make the tactic, and does the line then win the right piece?
2. `lineMotifs` now calls them three times: on the whole line, on the line after 2 plies, and after 4 plies. Ply 2 is the attacker's second move, so "Nb5 (quiet), ...h6, Nc7+ (fork)" is found.
3. A later start counts only if the _whole_ line still wins: otherwise a line that dropped a piece first could claim the tactic that only won it back.
4. `detectMotifs` adds the best line's tactics for every mistake. `retagMotifs` does the same for stored mistakes in database version 8, adding labels and never removing one.

**5. Puzzle start (apps/web/src/puzzles/PuzzlesPage.tsx, `intro`)**

1. When a puzzle comes up, its game is read from IndexedDB, and `openingMove(pgn, puzzle)` replays the PGN to find the move before the puzzle (ply - 1). It checks that this move really leads to the puzzle's position.
2. The board is not drawn until that is known, then starts on the position _before_ the move. chessground is created with that position (`fen` in its first config), so nothing slides in from the starting position.
3. After 500 ms the board gets the puzzle position; chessground animates the opponent's move and highlights it. Only then can you move (`data-status` is `intro` until then).

**6. Typed moves (apps/web/src/board/promotion.ts, `parseTypedMove`)**

It tries the text as typed, then with a capital first letter (`nf3` → `Nf3`), then upper case, then with `=Q` (a pawn to the last rank). `b4` is tried first as a pawn move, so a b-pawn is never read as a bishop. Squares like `g1f3` go straight to chess.js. The first form chess.js accepts wins.

## Files to read, in order

1. `apps/web/src/data/scope.ts`, then `listGames` in `stats.ts`.
2. `apps/web/src/board/Board.tsx`: the `fitHeight` effect and `MoveInput`.
3. `packages/core/src/tactics.ts`: `isLineFork`, `lineMotifs`. Then `linesMotifs` and `retagMotifs` in `motifs.ts`.
4. `apps/web/src/puzzles/PuzzlesPage.tsx`: `intro`. `openingMove` in `puzzles.ts`.
5. `e2e/layout.spec.ts`: the sample games, the board fitting, no sideways scroll, typed moves.

## Common mistakes

- **Measuring the whole frame instead of the board.** The frame also holds the typing box; using its height would make the board too big by that much.
- **Re-mounting to refresh data.** It is simple, but it resets the page's own state (a selected row). For a rare action like switching accounts that's fine; for something frequent it would annoy.
- **Trusting a tactic from a later move without checking the whole line.**

## Try this

1. Change `START_PLIES` in tactics.ts to `[0]` and run the core tests: the quiet-move tests fail.
2. Remove `position: relative` from `.table-scroll` and run `e2e/layout.spec.ts` at phone width: the Games page scrolls sideways again.
3. Set `INTRO_MS` to 2000 in PuzzlesPage.tsx and watch the opponent's move.
