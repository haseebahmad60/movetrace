# 52. One look for every page

Decisions D-210 and D-211.

## What it does

1. Every page uses the same colors, font, tabs, tables and panels.
2. The home page shows a position from your own games and starts training with it.

## How it works, step by step

**The look** (`apps/web/src/styles.css`)

1. `:root` at the top holds the named values: `--felt`, `--accent`, `--trace` and so on.
2. `:root[data-theme='dark']` gives the same names other values. No page needs its own dark rules.
3. `main.tsx` loads the font. `font-stretch` picks the width: wide for titles, narrow for the menu.
4. `.card` is a plain section with a thin line above it. `.panel` is a real box, for things you act on.
5. `.views` and `.view` are the tabs on Progress, Deja vu and Openings.

**The position on the home page**

1. `overview` in `stats.ts` calls `nextPuzzle`. It takes the most overdue review. If none is due, it takes the new mistake that cost the most.
2. `NextStep.tsx` picks what to show: no games yet, analysis running, games to analyze, a puzzle, or nothing left today.
3. `HomeBoard.tsx` draws the board. It is loaded separately, so the text shows first.
4. "Start training" links to `#/puzzles?first=<id>`. The queue in `puzzles.ts` puts that puzzle in front, if it is still waiting.

## What to read, in this order

1. `styles.css`: the first 90 lines
2. `components/NextStep.tsx`, then `HomeBoard.tsx` and `Trace.tsx`
3. `stats.ts`: `nextPuzzle`
4. `puzzles.ts`: `first` in `QueueOptions`
5. `test/puzzles.test.ts`: the two tests about `first` and `next`

## What happens behind the scenes

The font is one file. Without the preload line, the browser would find it only after reading the CSS, show the text in another font, and then swap it. The build gives the file a name with a code in it, and Vite changes the preload line to match.

## Common mistakes

- Writing a color directly in a page. It looks right in the light theme and wrong in the dark one. Use a variable.
- Putting everything in a box. When all things are boxed, no box means anything.
- Using color alone to say something. The gold dots always have text beside them, because a screen reader can't see dots.

## Try it yourself

1. Change `--felt` and reload. What changes, and what doesn't?
2. Set `--trace` to a dark color. Why is the current page hard to find now?
3. Open `#/puzzles?first=wrong-id`. What does the queue do?
