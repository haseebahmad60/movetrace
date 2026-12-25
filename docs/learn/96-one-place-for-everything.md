# 96. One place for everything

Decisions D-474 to D-476, D-478 and D-479. Read notes 45 (the big board) and 50 (whole-line puzzles) first.

## What it does

- Every page with a board has one place for the answer and one for the buttons. They don't move.
- A wrong move stays on the board for a moment with a red cross.
- A list page starts with its list. What you need now and then is one line that opens.
- A page without data says what will be there and has the one button that gets it.

## A wrong move, step by step

1. You drop a piece. `onMove` in `PuzzlesPage.tsx` asks `judgeMove`.
2. The move is wrong. `showRefused` keeps the position after it, and the board shows that position with a cross on the square.
3. `BoardStatus` says so in its fixed place: a red square and "Nf6 isn't it". The reason stands right under it.
4. After 0.7 seconds the board shows the real position again. A press on the board ends the wait earlier, so you can take the next piece at once.

The puzzle itself never changed. Only the picture did, for a moment.

## The two fixed places

`BoardStage` has a slot called `actions`. Beside the board it is the foot of the panel, and only the part above it scrolls. On a phone it comes right after the board. `useRoomBesideBoard` tells which of the two it is, because CSS can't move an element into another one.

`BoardStatus` always takes the height of a title and a line. So the text can change and nothing below it jumps. When things jump like that, it is called a layout shift.

The puzzle page, the Lichess puzzles, the Deja vu drill and "Learn from your mistakes" all use these parts. Before, each of them had its own.

## A page without data

`NothingYet` asks three questions in this order: Are there games? Is an analysis running? Are games waiting? Each answer has one button. The page only gives the sentence that says what will be here.

The Puzzles page has one more case. An empty daily queue can mean "no puzzles yet" or "all done for now". `nextReview` tells them apart and says when the next puzzle comes back.

## Lists first

- **Games:** the numbers are on the home page, so they left this one. The filters are one row.
- **Mistakes:** the three kinds are buttons with their numbers, so you see how many there are before you choose.
- **Folded parts** use `<details>` and `<summary>`. The browser opens and closes them, also with the keyboard, without a line of JavaScript.

## Files to read, in this order

1. `apps/web/src/components/BoardStage.tsx` and `board-stage.css`
2. `apps/web/src/components/puzzle-parts.tsx`: `BoardStatus`, `useRefusedMove`, `NextButton`
3. `apps/web/src/pages/PuzzlesPage.tsx`: `onMove`, then the `return` at the end
4. `apps/web/src/components/NothingYet.tsx`, then `NothingDue` in `PuzzlesPage.tsx`
5. `apps/web/src/pages/GamesPage.tsx` and `apps/web/src/components/AnalyzeBar.tsx`
6. `apps/web/src/components/WeakSpots.tsx`

## Behind the scenes

- **`aria-live="polite"`** on the status makes a screen reader read each new text. The cross on the board is only a picture, so the words have to say the same.
- **Why are the step buttons drawn as SVG?** The old signs were characters like ⏮. Some systems show such a character as a colored picture, and theirs is blue.
- **Touch targets.** A finger needs about 24 px at least, better 44. The dots for the games of a position are 14 px wide, so the link around each dot is bigger than the dot.

## Common mistakes

- **A disabled button instead of none.** It takes room and doesn't say why it is off. Show the button when it does something.
- **"No data" as the only text.** Say what to do next.
- **Testing only with full data.** Most of the empty pages here were never looked at, because every developer has games.

## Try this

1. Set `REFUSED_MS` to 0 and play a wrong move. Would you have noticed it?
2. Put the buttons back into the panel's text and solve a puzzle on a narrow window. Where are they after a long explanation?
3. Open the app in a private window and go to every page. Can you get to your first puzzle without help?
