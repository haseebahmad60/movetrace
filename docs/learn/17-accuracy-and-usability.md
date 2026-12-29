# 17. Accuracy and the usability pass

## What it does

- Every analyzed game gets an **accuracy** from 0 to 100: how close your moves were to Stockfish's. It's the same method Lichess uses.
- The app now guides you: an **Overview** page (today it is called Home) with the one next step, and a card after import with "Analyze now". Stats and weak spots used to stand at the top of Overview and Games. Since December 24, 2026 the list comes first on Games (note 96).
- A review against **Nielsen's 10 usability heuristics** fixed a list of smaller problems. The full list is in docs/archive/usability-review.md.

## How accuracy works, step by step

`gameAccuracy(positions, color)` in `packages/core/src/accuracy.ts`:

1. Turn every stored eval into White's win chance (the same logistic curve as for mistakes). A checkmated position is 0 or 100.
2. For each of your moves, compare your win chance before and after. No loss gives 100. A loss gives `103.17 × e^(−0.0435 × loss) − 3.17`, plus 1. Losing 5 points of win chance gives about 81; losing 30 gives about 26.
3. Weight each move by how sharp the game was around it: the standard deviation of the win chances in a small window of moves. A slip in a calm, level position matters less than one in a wild fight.
4. Average two means of your move accuracies: the weighted mean from step 3, and the **harmonic mean**. The harmonic mean is pulled down hard by one small value, so a single blunder shows clearly.

The page computes accuracy from the stored evals (`withScores` in `apps/web/src/progress/stats.ts`) and saves nothing. So there's nothing to keep in sync, and games analyzed before this feature get an accuracy too.

## How the guidance works

1. `nav.ts` keeps the page in the address (`#/games`). `go(page)` changes the hash; `useRoute()` re-renders on `hashchange`. Back and refresh work for free.
2. `engine/run.ts` holds the one analysis run in module state, outside React. Components subscribe with `useSyncExternalStore`. So the header can show "Analyzing 3/20" on any page, and leaving the Games page no longer hides the Stop button.
3. `NextStep` looks at the overview numbers and picks one card: no games means import; games waiting means analyze (with a time estimate and a button that starts it); puzzles due means train; otherwise "all caught up".
4. The Import page shows the same kind of card right after a successful import.

## Files to read, in this order

1. `packages/core/src/accuracy.ts` and `packages/core/test/accuracy.test.ts`
2. `apps/web/src/progress/stats.ts`
3. `apps/web/src/ui/nav.ts`
4. `apps/web/src/engine/run.ts`
5. `apps/web/src/home/NextStep.tsx`, then `apps/web/src/home/OverviewPage.tsx` and `GamesPage.tsx`
6. docs/archive/usability-review.md

## Behind the scenes

- **Heuristic evaluation** means checking a design against known rules instead of testing with users. It's cheap and catches the obvious problems. It doesn't replace watching a real person use the app: Haseeb's "nothing happens after import" came from actually using it.
- **Why one next step, not a menu of options:** people new to an app don't know the order of things. Showing the one thing to do next is "recognition rather than recall".
- **Module state vs React state:** React state belongs to a component and dies when it unmounts. The analysis outlives any page, so it lives in a plain module with a list of listeners. `useSyncExternalStore` is React's official way to read such a store safely.
- **Estimates:** the analysis time estimate uses about 23 seconds per game per worker, from the Phase B benchmark. During a run it switches to the real average so far.

## Common mistakes

- Showing 0% accuracy for games that aren't analyzed. A dash or "Not analyzed yet" is honest; a zero is wrong.
- Starting heavy work without asking. The app offers "Analyze now" instead of starting by itself.
- Error messages that show internals (URLs, status codes) to users.

## Try this

1. Change the weighting so every move counts the same (weight 1). Analyze a game where you blundered once. How much does the accuracy change?
2. Add a sixth stat tile: accuracy in your last 10 games compared with all games.
3. Pick one heuristic from docs/archive/usability-review.md and find something in the app that still breaks it. (Hint: what happens on a phone-sized screen?)
