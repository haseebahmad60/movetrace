# 127. A small screen

Decisions D-624 and D-625. Read notes 45 (the board in the middle) and 95 (the menu and Back) first.

## What it does

- Turn the phone on its side, and you see the whole board. What the app says about it stands beside it.
- The Games page shows games on the first screen, and not only filters.
- In a review the reason comes first, the tools after it.
- Back closes what is open: the menu, a question, a drill, a line. It leaves the page only when nothing is open.
- In the installed app, pulling the page down no longer loads it again.

## How we found it

We opened every page in the sizes of a Redmi Note 10 Pro: 393 by 830 pixels upright, and about 370 high on its side. Then we asked one question for each page: how much of the first screen is what I came for?

|                                | Before                              | Now                         |
| ------------------------------ | ----------------------------------- | --------------------------- |
| Board on its side, top edge    | pixel 147 of 370, the rest cut off  | whole board in the window   |
| Games page, first game         | pixel 720 of 830                    | pixel 558                   |
| Review, reason for a bad move  | under the tools, off the screen     | right under the move's name |
| Games table on a laptop, a row | 131 pixels high, the name broken up | 41 pixels, name in one line |

## The board on its side, step by step

1. `Board.tsx` measures nothing for this. It is only CSS: `@media (min-width: 40rem) and (max-height: 30rem)` means "wide enough for two columns and very low".
2. `board-stage.css` makes two columns. The board is in the first one. Everything else is stacked in the second: what to do, the buttons, the explanation, the game.
3. The board gets `position: sticky`. You scroll the text, and the board stays.
4. Its size is `round(down, min(100svh - 4rem, 50vw), 8px)`: as high as the window under the header, at most half as wide, and a multiple of 8 so that every square has whole pixels.
5. The menu at the bottom would take about a sixth of the height. So `site-header.css` puts it back into the header, and the header gets slim.

## Back, step by step

1. A component calls `useBackCloses(open, close)`.
2. While `open` is true, the hook holds a `CloseWatcher`. The browser gives Back to it and not to the page.
3. Its `onclose` calls `close`. The component closes, and the hook lets the watcher go.
4. Two things open at once? The browser asks the newest one first. So Back closes a promotion picker and leaves the drill under it open.

On a computer the same `CloseWatcher` hears the Escape key.

## Files to read, in this order

1. `apps/web/src/board/board-stage.css`: the comment at the top, then the last block
2. `apps/web/src/board/BoardStage.tsx`: `beside`
3. `apps/web/src/ui/back-closes.ts`
4. `apps/web/src/ui/SiteHeader.tsx`: `MoreMenu`
5. `apps/web/src/styles.css`: `.filters.bare`
6. `e2e/small-screen.spec.ts` and `e2e/back.ts`

## Behind the scenes

- **Why `svh`?** A phone's browser hides its address bar when you scroll. `100vh` counts the window without the bar, so a board of that size is cut off at first. `svh` is the small height, with the bar. The board then keeps one size.
- **Why ask for the height and not for "landscape"?** A small browser window on a laptop has the same problem, and a tablet on its side has not. The height is what is missing.
- **One border, two files.** `BoardStage.tsx` asks `matchMedia` the same question as the CSS, because the panel moves in the HTML too. The CSS ends at `30rem` and the other block begins at `30.01rem`. If only one of the two changes, a window in between gets half of each.
- **Why `overscroll-behavior: contain` only in the app?** In a browser tab, people know that pulling reloads. In the app nobody expects it, and there it starts the puzzle again.
- **How do you test Back?** Playwright can't press the button of an Android phone. `e2e/back.ts` puts a small `CloseWatcher` of our own into the page and closes the newest one. The real one was tried with Escape.

## Common mistakes

- **Testing only upright.** All our phone tests did that. Nobody saw the cut board.
- **Hidden labels that make the page wider.** The names for screen readers are 1 pixel big and `position: absolute`. In a row you push sideways they stood outside of the screen, and the whole page could be pushed too. `position: relative` on the row keeps them inside.
- **Adding a history entry for each open menu.** It is the old trick for Back. Then Forward opens the menu again, and a reload has one entry too many.
- **A bigger area to scroll instead of a better order.** Ask what can go down, not what can shrink.

## Try this

1. Open the developer tools, turn on the phone view, pick 844 by 390 and open a puzzle. Then remove the last block of `board-stage.css`.
2. Remove `position: relative` from `.filters.bare` and run `pnpm e2e small-screen`. Which test fails, and with which number?
3. In the console: `const w = new CloseWatcher(); w.onclose = () => console.log('closed')`. Click into the page and press Escape twice. Why is there only one line?
