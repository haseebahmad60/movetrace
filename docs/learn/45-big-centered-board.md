# 45. A big board in the middle

Decisions D-140, D-141 and D-142.

## What it does

The game review, the analysis board, the opening explorer, Deja vu, Puzzles and an opened mistake share one layout. The board is in the middle of the window and as tall as the window allows. The tools are on the right. Extra things (the graph, key moments, related games) are on the left.

## How it works, step by step

1. A page gives `BoardStage` its parts: `top`, `board`, `bottom`, `panel` and `side`. The component only puts them in a CSS grid.
2. The grid has named areas. On a wide window they are `top board panel`, `side board panel`, `bottom board panel`. The board covers all three rows.
3. The left and right columns have the same width rule, `minmax(18rem, 30rem)`. Equal sides mean the middle column is in the middle of the window.
4. The eval bar is outside the grid's sums (`position: absolute`). If it counted, the board would be 18 px off center.
5. `Board.tsx` measures how much height is left below the top of the board and writes it to a CSS variable, `--fit-h`. The CSS takes the smaller of that height and the free width (`--room`).
6. The panel has `contain: size`. That tells the browser to ignore its content when it works out the row's height. So a long move list scrolls inside the panel and never makes the page taller.
7. Two media queries change only the grid areas for smaller windows. The HTML stays the same, so nothing is drawn twice.

8. One thing needs JavaScript. A puzzle's question belongs in the panel on a laptop, but above the board on a phone. `useRoomBesideBoard` listens to the same media query as the CSS and says which one it is.
9. On the Mistakes page the address decides what you see. Without an `id` it is the table. With one, it is that mistake on the big board. So Back and refresh work without extra code.

## What to read, in order

1. `apps/web/src/components/BoardStage.tsx`: the parts.
2. `apps/web/src/components/board-stage.css`: the three layouts.
3. The `fit` function in `apps/web/src/components/Board.tsx`.
4. `apps/web/src/components/EngineView.tsx`: `useLiveEngine` runs the engine once. `EngineBoard` and `EngineLine` show it in two places.
5. `apps/web/src/pages/AnalysisPage.tsx`: the shortest page that uses it all.
6. `apps/web/src/pages/MistakesPage.tsx`, `components/MistakeDetail.tsx` and `components/MistakeList.tsx`: one page with two views.
7. `expectBigCenteredBoard` in `e2e/layout.spec.ts`: the test.

## Behind the scenes

chessground draws squares of whole pixels. A board of 455 px gets squares of 56 px, which is 448 px, and leaves an empty strip. So the size is always rounded down to a multiple of 8.

## Common mistakes

- Putting something under the board. It takes height, so the board shrinks. Use the panel.
- Calling `useLiveEngine` twice on one page. That starts two searches.
- Centering the board together with its eval bar. It looks centered, but it isn't.

- Letting the menu wrap to two rows. The site uses each computer's own font, and a wider font did that on GitHub's test machine: the board lost 48 px. The menu is tighter on laptop widths for this reason.

## Try changing

- Remove `contain: size` from `.stage-panel` and open a long game. What happens to the page's height?
- Change `30rem` to `20rem` in only one of the two outer columns. Where does the board go on a wide screen?
- Remove the rounding to 8 px and look at the edge of the board next to the eval bar.
