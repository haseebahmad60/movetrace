# 100. Deja vu for all your games

Decisions D-520 to D-522. Read notes 44 and 55 (Deja vu) and 70 (the worker for big sums) first.

## What it does

You import your games, and a few minutes later Deja vu knows the mistakes you repeat in all of them. No game has to be analyzed for it. The same answers feed "Mistakes you repeat in the opening" and the advice on the home page.

## Why it changed

Deja vu needs many games, because a repeat only shows when a position comes back. But a full analysis checks every position of every game. For 874 games that is about two hours on a laptop. Most players would analyze their newest 50 games and see an almost empty list.

The way out is a question: which positions does Deja vu really need? Only the ones that come back. In those 874 games, 1,346 of 64,286 positions are enough. That is one in fifty.

## How it works, step by step

1. **Find the repeats.** `openRepeats` groups the positions of all games by their key. A group with two or more games is a repeat. The most common ones come first.
2. **Add the position after each move.** One score says how good the position is. To know what a move cost, you need the score before it and after it. So the check also takes the position after every move that was played there.
3. **Leave out what is known.** Positions of analyzed games have a score already. Positions from an earlier check are in the table `positionEvals`.
4. **Search.** `searchPositions` gives 40 positions at a time to the engines and saves the answers. Then it looks again how many engines are free.
5. **Use the answers.** `addEngineFacts` fills in the scores of a game. It takes them from the analysis, or from the table when there is no analysis. After that, the rest of Deja vu doesn't care where a score came from.
6. **Tell the pages.** `dataChanged()` says that something new is there. That happens after 100 positions, after 400, and at the end. Not after each one, because a page needs a moment to work everything out again.

## Files to read, in this order

1. `packages/core/src/repeat-check.ts` and its test
2. `apps/web/src/engine/repeat-search.ts`: the search
3. `apps/web/src/engine/repeat-run.ts`: start, stop, progress, the lock
4. `apps/web/src/dejavu/dejavu.ts`: `positionEvals`, `addEngineFacts`
5. `apps/web/test/repeat-check.test.ts`
6. `packages/core/src/same-mistake.ts`: which games count (D-521)

## Behind the scenes

- **Is a quick check as good as an analysis?** The depth is the same (14). We compared both on 2,169 moves, and the verdict was the same for 99.9% of them.
- **`analyzed` is not the same as "has scores".** A checked game has scores for a few positions. Pages that average over whole games must still ask for `analyzed`, or a game would count as perfect because only its good moves were checked.
- **Two tabs.** Both would start the check. They take turns with the Web Lock `movetrace-repeat-check`, and the second one finds nothing left to do.
- **Why is it not in the backup?** It can be worked out again in minutes. A backup should hold what can't. With an account, your other devices get the answers through the sync (D-631, note 129).
- **"4 of 6 games", not "4 of 203".** Nearly the same position came up in 203 games. In most of them the usual move was fine. Those games say nothing about the mistake, so they don't count.

## Common mistakes

- Searching only the position before the move. Then you know the best move, but not what your own move cost.
- Reloading the page after every answer. The lists would jump the whole time, and the page would be slower than the engine.
- Counting the check's own engines as busy. Then it would step aside for itself and use one engine for ever.

## Try this

1. In `repeat-check.ts`, change `MIN_GAMES` from 2 to 3. How many positions are left in your own games? Which mistakes disappear?
2. Start the check, press "Stop", open another page, come back and press "Go on". Which line in `repeat-run.ts` makes sure nothing is searched twice?
3. In `addEngineFacts`, set `analyzed: true` for every game. Which numbers on the Openings page become wrong?
