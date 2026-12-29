# 90. Draw arrows on the board

Decision D-420. Read note 82 (playing a line) first if you don't know `Board.tsx` yet.

## What it does

Hold the right mouse button on a board, drag, and let go: that draws an arrow. A right-click without dragging circles the square. It helps you think: draw what attacks a square and what defends it, then count.

| You do                | You get              |
| --------------------- | -------------------- |
| Right button and drag | A yellow arrow       |
| Right-click           | A yellow circle      |
| Shift, Ctrl or Alt    | Green, red or purple |
| The same arrow again  | It is gone           |
| Left-click            | Everything is gone   |
| Shift and left drag   | A green arrow        |

## How it works, step by step

1. chessground, the board library, can already draw. `drawable.enabled` turns it on.
2. You press the right button. Our listener `startDrawing` hears it first and asks the browser for the next frame.
3. chessground hears the press, starts an arrow, and asks for the next frame too.
4. The next frame comes. Ours was first in line, so it sets the color. Then chessground paints.
5. You let go. chessground puts the arrow in its list `drawable.shapes`.
6. The position changes, for example because you move. The list is emptied.

## Files to read, in this order

1. `apps/web/src/board/draw.ts`: which key gives which color
2. `apps/web/src/board/Board.tsx`: the first effect (`drawable`, `startDrawing`), then `drawn` in the second one
3. `e2e/draw.ts`: how a test holds the right button
4. `e2e/draw.spec.ts`

## Behind the scenes

- **Two lists of arrows.** `autoShapes` are the app's own, like the best move. `shapes` are yours. The app can change its arrows and leave yours alone.
- **Why hand your arrows back?** `api.set()` with a position empties `shapes`, also if the position is the same. Our effect runs on every changed prop, so your arrows would go when you flip the board. `shownFen` remembers the position the arrows belong to.
- **Why is "blue" purple?** In chessground the keys pick one of four brushes by name: green, red, blue and yellow. The app has no blue, so we changed the color behind the name.
- **Why is there a `contextmenu` listener?** On Windows the browser's menu opens when you release the right button. chessground stops it on the board, but an arrow can end beside the board. The listener stops one menu and then removes itself (`once`).
- **Why not on the home page?** That board is a link to a puzzle. A right-click on a link should open the browser's menu.

## Common mistakes

- Testing "it is still there" right after a click. The old picture is still on the screen for a moment, so the test always passes. Wait first, then look.
- Setting the color in the `mousedown` listener itself. The arrow doesn't exist yet at that moment.
- Leaving out `capture: true`. chessground calls `stopPropagation()` on the press, so a normal listener on the element around it never hears it.

## Try this

1. In `Board.tsx`, set `defaultSnapToValidMove` to `true` and draw from a1 to h5. Where does the arrow end?
2. Replace `drawn` with `[]`, draw an arrow on the analysis board and press "Flip". What happens, and which test fails?
3. Give the yellow arrows another color. Which of the app's own arrows change too, and why?
