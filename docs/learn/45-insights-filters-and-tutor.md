# 45. Insights with filters, and the Tutor

Decisions D-150 and D-151. Read note 40 first.

## What it does

- **Insights** answers questions about your games. You pick a measure, a split and filters.
- **Tutor** tells you what to work on. It compares you with your opponents and with Lichess players at about your level.

## How Insights works, step by step

1. `gameFacts` turns each analyzed game into facts per move. New facts: your win chance before the move, material, queens on the board, and if your error was punished.
2. `insight(games, metric, dimension, filters)` first drops games that fail a game filter ("as Black").
3. Then it drops moves that fail a move filter ("only endgame moves").
4. The rest is grouped and compared as in note 40.
5. The choice lives in the address: `only=phase:endgame|color:black`. So Back undoes "Look closer".

A game has one result. So the score can't be filtered by moves, and `usableFilters` drops those filters.

## How the Tutor works, step by step

**Making the averages (once, on a developer's machine)**

1. `pick` reads a big file of Lichess games and keeps a random sample. It uses reservoir sampling: game number 500 replaces a kept game with chance 100/500. In the end every game had the same chance, and the file never has to fit in memory.
2. `analyze` runs our Stockfish at depth 14 on every position. This takes hours, so it saves each game and can continue.
3. `average` works out each number per band, then fits a straight line over the bands.

**On the page**

1. `approximateLichessRating` turns your Chess.com rating into a Lichess rating.
2. `levelReport` compares your numbers with that band. The two uncertainties are added as squares (`Math.hypot`).
3. "Work on next" lists the clearest gaps. A row where you are ahead of one group and behind the other is in neither list.

## Files to read, in order

1. `packages/core/src/game-facts.ts`: the `MoveFact` fields.
2. `packages/core/src/chess-insights.ts`: `gameKey`, `moveKey`, `insight`, then `levelReport`.
3. `packages/core/src/rating-sites.ts`.
4. `apps/web/src/components/InsightExplorer.tsx`, then `TutorReport.tsx`.
5. `apps/web/scripts/build-levels.ts`.

## Common mistakes

- **Comparing numbers from different engines.** A deeper engine finds more errors. The averages would then make everybody look good or bad.
- **Using only games that have an analysis on Lichess.** People analyze special games. That sample is not the average game.
- **Trusting the level too much.** 1500 on Chess.com is not one exact Lichess rating. Try the band above and below.
- **Digging until something is red.** With enough filters, some bar will stand out by luck.

## Try this

1. Add a question with two filters to `QUESTIONS`.
2. Change the uncertainty in `levelReport` to use only your side. Which test fails?
3. In `fitLine`, give every band the same weight. How much do the numbers move?
