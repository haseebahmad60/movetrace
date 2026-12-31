# 131. The player goes first

Decisions D-633 to D-637. Read note 06 (the Stockfish worker) and note 121 (an analysis on a phone) first.

## What it does

On a phone, checking a puzzle move could take several seconds, and so could the opponent's answer. Deja vu lagged. Now the answer to a move comes in well under a second in most cases, also while games are analyzed.

## What was wrong

Opening Deja vu starts a check of the moves you repeat, in up to six engines. That check goes on when you leave the page. Then you solve a puzzle, and its engine is number seven. A phone like Haseeb's has eight cores, but only two of them are fast. So all of them were slow, and the page itself had to wait too.

## How it works, step by step

1. Every engine is made with a role: `worksFor: 'player'`, `worksFor: 'background'` or none. The live engine has none.
2. Before a background engine searches, it waits in `playerDone()` until nobody needs the phone.
3. When a player's engine starts, or you touch the page, `interrupt()` tells the background engines to stop. They throw away what they have and wait again.
4. While you think about a puzzle, `prepareStep` asks the questions that come after the right move. The answers go into a small list by position.
5. You play the right move. `nextStep` asks the same questions and finds the answers in the list. If one is still being searched, it waits for that search and doesn't start a second one.
6. You play another move. The search ahead stops, and the engine looks at your move. If it loses more than 30 points at depth 12, that is enough.
7. After the last move the page says "solved" at once. `recordAttempt` saves it, and then the XP appears.

## Files to read, in order

1. `apps/web/src/engine/player-first.ts`: all of it, it is short
2. `apps/web/src/engine/engine.ts`: `inTurn` and `rest`
3. `apps/web/src/puzzles/check-engine.ts`: `checkPosition`, then `searchAhead`
4. `apps/web/src/puzzles/puzzles.ts`: `judgeMove`, `nextStep`, `prepareStep`
5. `apps/web/src/puzzles/usePuzzleRun.ts`: the effect that calls `prepareStep`, and `finish`
6. `apps/web/test/player-first.test.ts`

## Behind the scenes

- "stop" is a normal command of chess engines. The engine then answers with the best it has so far. We can't use that answer, because the app promises depth 14.
- The search is quick the second time, because the engine keeps the positions it has seen in a table of 16 MB.
- Touching counts for 0.8 seconds more. A list still rolls after you lift the finger, and a tap has to draw a new page.
- `content-visibility: auto` lets the browser skip the lines of a long list that are off the screen. Nothing is removed, so the browser's own search still finds them.

## How we measured

Slowing down only the page in the developer tools leaves the workers at full speed, and the workers were the problem. So the whole browser got a third of each core, and the page was slowed down once more. The scripts are in the project files under `phone-speed`. A real phone will have other numbers.

## Common mistakes

- Measuring with one tab and nothing else going on. Alone, the puzzle engine was quick.
- Saving the answer of a search that was stopped.
- Stopping a search that somebody has started to wait for. That is why a search ahead has the field `wanted`.

## Try this

1. In `checkPosition`, remove the part that joins a running search. Which test fails, and what would you notice in the app?
2. Set `CALM_MS` to 10,000 and start an analysis. What happens to it while you scroll?
3. Set `CLEAR_DROP` to 5. Why is that a bad idea? Read D-190 for the answer.
