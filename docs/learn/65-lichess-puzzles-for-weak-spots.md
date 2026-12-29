# 65. Lichess puzzles for weak spots

Decisions D-300 to D-302. Read note 57 first.

## What it does

You have a weak spot, for example forks, but only four fork mistakes of your own. This page gives you more forks, from other people's games, at your level. Your own mistakes still come first.

## How it works, step by step

1. **Before the app is built**, a script reads Lichess's list of 6.2 million puzzles and keeps 20,665 good ones. It writes one file per theme and level, like `fork-1400.csv`.
2. **Pick the theme.** `loadTopics` asks for your clear weak spots. If there is none, it takes the tactic that cost you the most points lately. `practiceThemeOf` turns "fork mistakes" into the theme `fork`.
3. **Find the level.** The first time, `practiceStart` takes your Chess.com ratings and moves them to Lichess's scale.
4. **Load two files**, your band and the closest neighbor. `practiceBands` chooses them.
5. **Pick a puzzle.** `pickPractice` takes one near your level that you did not do yet. Every third one is an old miss, if one has rested for a day.
6. **Play.** The board shows the opponent's last move, then you move. The right moves are in the file, so a right answer needs no engine. A wrong one goes to Stockfish, only to say why.
7. **Save.** `notePractice` updates your level and remembers the puzzle. Then step 4 starts again with the new level.
8. After 10 puzzles you see how it went.

## Files to read, in this order

1. `packages/core/src/practice.ts`: all the rules, no browser needed
2. `packages/core/test/practice.test.ts`: the simulation in "finds the real level"
3. `apps/web/scripts/build-lichess-puzzles.ts`
4. `apps/web/src/puzzles/practice.ts`: files, saving, and `judgePractice`
5. `apps/web/src/puzzles/usePractice.ts`: the steps of one set
6. `apps/web/src/puzzles/PracticePage.tsx`

## Behind the scenes

- **Why files and not a database?** The puzzles never change. A plain file can be served by the same free host as the page, is fast everywhere, and works when the API is down.
- **Why is the line in the file one move longer?** Lichess stores the position before the opponent's mistake. The first move is that mistake, and we play it on the board so you see what just happened.
- **Why a hash of the id to choose the puzzles?** It is a shuffle that always gives the same order. Running the script twice gives the same files, so Git shows no false changes.
- **What does `run.current` do in `usePractice`?** It is a counter. If you skip while the engine still thinks, the answer comes back with an old number and is dropped.

## Common mistakes

- Comparing ratings of different sites. 1500 on Chess.com is not 1500 on Lichess.
- Calling the most common tactic a weak spot. It may be as common for your opponents. The page words the two cases differently.
- Picking all 10 puzzles at the start. If the level was a bad guess, you would get 10 bad puzzles.

## Try this

1. Set `PRACTICE_GAP` to 400 and run the simulation test. Does it still find the level? Why is it slower?
2. Change `MIN_POPULARITY` in the script. Which themes lose files first?
3. Open the Network tab and solve puzzles until your level crosses 1600. When is the next file loaded?
