# 135: One choice in many places, and a drill that doesn't repeat

## What it does

1. Beside every "Analyze" button you choose which games it takes: all, or only rapid, blitz, bullet or daily (D-641).
2. A drill in Deja vu asks for each move once. Only a move that needed help comes again (D-640).

## Part 1: the choice

### How it works, step by step

1. `AnalyzeOnly` is the small list. It counts the waiting games of each kind.
2. You pick "Only rapid". `setPref('analyzeOnly', 'rapid')` saves it in `localStorage`.
3. `usePref` tells every open part of the page. The number of games, the minutes and the button change together.
4. The button starts the analysis with the games from `ofKind`.
5. When the app analyzes new games by itself, `analyzeNewGames` reads the same setting.

### Why one setting and not one per page

The first version of this idea was already there: the filter on the Games page. The home page didn't know about it and took every game. Two places with their own idea of "which games" will disagree one day. So there is one value and one function, and all pages ask them.

## Part 2: the drill

### How it works, step by step

1. `drillPositions` picks the questions. Two positions with the same good move would be the same exercise, so one is left out.
2. `useDrill` plays up to three moves with you. Each move that needed help goes into the list `missed`.
3. The round ends. `drillRound` counts the position as right if `missed` is empty.
4. If it isn't, the next round asks only the moves in that list (`again`).
5. When every position went right, the drill is done.

### Why not three times

Saying the answer again after five seconds feels like learning, but the answer is still in your short memory. What helps is remembering it after some time. Puzzles do that with their schedule, and your next game does it too.

## Files to read, in this order

1. `apps/web/src/settings/prefs.ts`: one list of all small choices
2. `apps/web/src/games/AnalyzeOnly.tsx`
3. `apps/web/src/games/AnalyzeBar.tsx`, then `AnalyzeMore` in `apps/web/src/home/NextStep.tsx`
4. `apps/web/src/games/import-on-open.ts`: `analyzeNewGames`
5. `drillRound` in `packages/core/src/spots.ts`
6. `apps/web/src/dejavu/useDrill.ts`, then `Drill.tsx`
7. Tests: `apps/web/test/analyze-only.test.ts`, `e2e/analyze-only.spec.ts`, `e2e/dejavu.spec.ts`

## Behind the scenes

- **"No rapid games are waiting" still shows the list.** If it went away, you could not switch back.
- **The analysis by itself reads an index.** `timeClass` is an index in Dexie, so it gets the ids of all rapid games without loading one game.
- **Old drills still fit.** The saved row looks the same as before, so an older version of the app on your laptop can read it.

## Common mistakes

- Filtering in the button but not in the text. Then the page says "60 games" and analyzes 24.
- Counting "how many are analyzed" from the filtered list. That number decides if the first run is a short one, so it needs all games.

## Try it

1. Add "rapid and blitz" as a choice. Which function has to change, and which pages don't?
2. Remove the `answers` set in `drillPositions`. Which test fails?
3. Make a drill that is finished come back after a week. Where would you save the date?
