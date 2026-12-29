# 56. Checking the checker: how accurate is the analysis?

Decisions D-240 to D-244. The results are in [accuracy-check.md](../accuracy-check.md).

## What it does

Movetrace tells players "this was a mistake". If that is wrong, nothing else in the app matters. `check-accuracy.ts` takes real games of beginners, club players and advanced players, runs the app's analysis, and lets a stronger engine judge the results.

The same idea was used on Deja vu. It showed two real errors, and both are fixed.

## How the check works, step by step

1. **Pick games.** 162 random rated Lichess games: 54 per level, in bullet, blitz and rapid.
2. **Analyze** them like the app: small network, depth 14, every position.
3. **Sort every move into three groups.** Flagged (the app says mistake), near (it lost 10 to 20 points, so it's an inaccuracy) and fine.
4. **Judge a sample of each group** with the full network and about four times as many positions per move.
5. **Judge again, much deeper,** where the two disagree. A disagreement can also be the judge's own haste.
6. **Check puzzle answers.** For each puzzle, take the four most tempting other moves. Compare the app's "right" or "wrong" with the judge.

## Two numbers, not one

- **Precision:** of the moves the app calls mistakes, how many are? Only the flagged group can tell.
- **Recall:** of the real mistakes, how many does the app find? Only the _other_ groups can tell. A test that looks at flagged moves alone says nothing about it.

Fine moves are most of a game, so we judge few of them and scale up. If 30 of 1,000 moves were judged, each one stands for about 33 moves (`of` in the script).

## What it found in Deja vu

- **Boards 7 or 8 squares apart were usually different mistakes.** The same punishment worked in about 2 of 10 pairs. Within 4 squares it was just over half. Now boards further than 4 squares apart need the same answer from the engine.
- **"Played it right" was often luck.** In more than half of the nearby positions, the usual move was not a mistake at all. Playing another move there proves nothing. Now the engine checks this once per position, in the background (`move-tests.ts`), and only real tests count towards "fixed".
- **"Nd2" and "Nbd2" can be the same move,** and "Nd2" can be two different ones. Moves are now compared by their squares (`readMove`).

## Files to read, in this order

1. `packages/core/src/classify.ts`: the rule that is being checked
2. `apps/web/scripts/check-accuracy.ts`: `analyze`, `judge`, `report`
3. `packages/core/src/same-mistake.ts`: `readMove`, `sameReason`, then `sameMistakes`
4. `apps/web/src/dejavu/move-tests.ts`
5. `apps/web/test/move-tests.test.ts`

## Behind the scenes

- **Why not test with the same engine, only deeper?** It would share the blind spots of its network. The full network is about 50 times bigger.
- **Why does the page check positions by itself?** Asking at import would slow down every analysis for a page that may never be opened. Here it is a few seconds, once.
- **Leaving the page** aborts the `AbortController`. That terminates the engine. Answers are saved every 20 positions, so little is lost.

## Common mistakes

- Calling 95% precision "95% accurate". It says nothing about what was missed.
- Tuning a rule on the same games that test it. Then it fits those games, not chess.
- Trusting the judge blindly. It is stronger, not perfect.

## Try this

1. Change `MISTAKE_DROP` to 15 and run `report` again. Why can't it show the new recall?
2. Set `NEAR_SQUARES` to 8. Which test fails, and why is that the measured mistake?
3. What would happen if `goesWrong` forgot the "slower win" rule?
