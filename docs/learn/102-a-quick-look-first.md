# 102. A quick look first, then a close one

Decision D-524. Read notes 05 (finding mistakes) and 06 (the engine) first.

## What it does

Analyzing a game takes about 30% less time than before, and finds the same mistakes.

## The idea

A game has about 80 positions. Before, Stockfish searched all of them to depth 14. But most moves change nothing: the position was equal and stays equal. Nobody needs an exact number for that.

A mistake is different. Its size is the win chance before the move minus the win chance after it. So two positions have to be right, the one before and the one after.

That gives two steps:

1. Search every position quickly (depth 11). This takes about a third of the old time.
2. Look for moves that changed the win chance by 5 points or more. Search the positions around them again, to depth 14.

About one position in four gets the second search.

## How it works, step by step

1. `analyzeGame` calls `scanGame` and gives it a function that asks the engine about one position.
2. `scanGame` goes through all positions with the quick depth. A position with few pieces gets the full depth at once. In endgames a win can be 15 moves away, and a quick search doesn't see that far. With few pieces the full search is fast anyway.
3. `aroundChanges` compares each score with the next one. If the player chose the engine's own move, there is nothing to check.
4. The positions it names are searched again. Then it asks once more, because a new score can move the change. Example: the quick look says that move 10 loses a piece. The close look says it doesn't. Now the jump is between move 10 and move 11, so move 11 needs a close look too.
5. When nothing new comes up, the game is done.

## Files to read, in this order

1. `packages/core/src/scan-game.ts` and `packages/core/test/scan-game.test.ts`
2. `apps/web/src/engine/analyze.ts`: `analyzeGame`
3. `apps/web/test/engine.test.ts`: "the two steps of an analysis"

## Behind the scenes

- **Why 5 points, when a mistake starts at 20?** The quick look can be wrong. A real mistake of 20 points may look like 8 at first. The lower the limit, the less gets lost, and the more has to be searched twice.
- **Why does the core get a function and not the engine?** The core has no Web Worker and no browser. It says "I need position 12 at depth 14" and doesn't care who answers. In the app that is Stockfish, in the test a short function with made-up scores, and in `check-accuracy.ts` Stockfish under Node.
- **Why is the second search faster than a normal one?** The engine remembers what it searched before in its hash table. It is cleared once per game, not between the two steps.
- **How do we know it is as good?** We compared both ways on 93 games and let a much deeper search decide where they disagree. The engine doesn't even agree with itself: run the old way twice, and one mistake in six is a different one. They are all close to the limit of 20 points.

## Common mistakes

- Measuring the time with ten games only. In our tests the saving was anything from a quarter to a half, depending on which ten.
- Checking only that it is faster. The first question is what gets lost.
- Doing the second step once. Then a false alarm can hide the real mistake next to it.

## Try this

1. Set `CLOSE_LOOK_CHANGE` to 15 and run `scan-game.test.ts`. Which tests fail? What would you miss in a real game?
2. Write a test for a game where the quick look sees nothing, but the full depth would. What does `scanGame` do? Is that fine?
