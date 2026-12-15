# 05. Finding mistakes: win probability and the classifier

## What it does

For each move you made, it decides: fine, mistake, blunder, or missed win. It also records how bad it was (`drop`), which later decides how often the puzzle shows up.

## Why win probability, not centipawns

Stockfish scores in centipawns (100 = one pawn). But losing two pawns doesn't always matter the same:

- From +9 to +7: you're still completely winning. Who cares.
- From +0.5 to -1.5: a balanced game just became a likely loss.

`winPercent(cp)` turns centipawns into a chance of winning with a logistic (S-shaped) curve that Lichess fitted to millions of games: `50 + 50 * (2 / (1 + e^(-0.00368 * cp)) - 1)`. The curve is steep near 0 and flat at the ends. Measuring the drop in win chance automatically treats the two cases above differently.

## How it works, step by step

`classifyMove()` in `packages/core/src/classify.ts`:

1. If you played the engine's best move, it's fine. Stop.
2. Turn both evals (before and after your move) into your point of view. Stockfish gives White's view in our code, so for Black we flip the sign.
3. Skip decided positions: already at -6 or worse (nothing helps), or at +6 or better and still +3 or better after (you just took a slower road).
4. Convert both to win percent and take the difference: `drop = winBefore - winAfter`.
5. If you were winning (70%+) and aren't anymore (under 55%), it's a missed win. Otherwise 30+ points is a blunder, 20+ is a mistake.

`findMistakes()` in `mistakes.ts` runs that over every one of your moves in a game, then adds the extra tags: phase, clock, motifs, position key and structure key.

## Mates

An eval is either `{ cp }` or `{ mate }`. `toCentipawns()` turns mate-in-N into a huge number (10,000 minus N), so a faster mate ranks higher, and any mate beats any material. `{ mate: 0 }` means the side to move is already checkmated, which needs to know whose turn it is, so `classifyMove` handles it separately.

## Files to read, in this order

1. `packages/core/src/eval.ts`: `Eval`, `winPercent`, `toCentipawns`
2. `packages/core/test/eval.test.ts`
3. `packages/core/src/classify.ts`: `classifyMove`
4. `packages/core/test/classify.test.ts`: each test is one rule
5. `packages/core/src/mistakes.ts`: `findMistakes`
6. `packages/core/test/mistakes.test.ts`: Scholar's mate as a worked example

## Behind the scenes

The classifier is a pure function: same input, same output, no network, no database. That makes it easy to test (each rule has a test) and lets it run anywhere: the browser, the API, and later a phone.

The thresholds are constants at the top of the file (`MISTAKE_DROP`, `BLUNDER_DROP`, `WINNING`, `NOT_WINNING`, `DECIDED_CP`), so tuning them is a one-line change. Decisions D-010 and D-011 explain the numbers.

## Common mistakes

- Forgetting to flip the score for Black. Every Black mistake would look like a great move.
- Comparing the played move to the best move by SAN ("Nf3") instead of UCI ("g1f3"). SAN can differ in form for the same move (check symbols, disambiguation).
- Treating the eval after your move as "your" score. After you move, it's the opponent's turn.

## Try this

1. Change `BLUNDER_DROP` to 25. Which tests fail? Would you keep the change?
2. Add an `inaccuracy` kind at 10 points. What would you need to change in the web app's Mistakes page?
3. Work out by hand: White at +1.0 plays a move and is now at -1.0. What's the drop? Check with `winPercent` in a test.
