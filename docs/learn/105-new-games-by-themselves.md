# 105. New games by themselves

Decisions D-527 and D-528. Read notes 75 (the Settings page) and 94 (show something at once) first. The setting itself is older (D-346).

## What it does

You press "Import newest games", new games arrive, and the app asks once: "Should Movetrace get and analyze your new games by itself when you open it?" If you say yes, you never need the two buttons again.

## Why it changed

The switch existed, but it was off and nobody finds a switch that is deep in Settings. So the app asks at the moment you do the work by hand. That is when you know best whether you want it.

## How it works, step by step

1. `run` in `import-run.ts` does every import. Before it starts, it looks whether these accounts were imported before, and saves that as `again`.
2. `OfferOnOpen` shows the question if the import brought new games, if `again` is true, and if you never chose. `useIsChosen('onOpen')` knows the last one.
3. "Yes" saves `analyze` and calls `analyzeNewGames`. That takes the games of the last import, the newest 50, without the ones already done.
4. "No, thanks" saves `nothing`. That is also what the app does if you never chose. But now it is saved, so the question stays away.
5. At the next opening `watchOpening` calls `importOnOpen`. It asks Chess.com for new games, if the last time was an hour ago or more, and then calls `analyzeNewGames` again.
6. The home page keeps its headline meanwhile. `useSteadyAdvice` shows the analysis there only if there is nothing to train yet. What the new games change waits behind a link.

## Files to read, in this order

1. `apps/web/src/games/import-on-open.ts`, all of it
2. `apps/web/src/games/OfferOnOpen.tsx`
3. `apps/web/src/settings/prefs.ts`: `isChosen`
4. `apps/web/src/games/import-run.ts`: `run`
5. `apps/web/src/opening.ts`, then its two uses in `App.tsx`
6. `apps/web/src/home/useSteadyAdvice.ts`
7. `apps/web/test/import-on-open.test.ts`, then `e2e/import.spec.ts` and `e2e/win.spec.ts`

## Behind the scenes

- **When does an app open?** When the page loads, you would think. But a phone keeps a tab for days, and coming back to it loads nothing. The browser does send `visibilitychange`. If the last opening was an hour ago or more, the app treats that as a new one.
- **Why does the home page start over after an hour?** It says "0 of 5 puzzles solved today". The number comes from a live query, and that runs again when data changes. At midnight no data changes, so a tab from yesterday still said 5 of 5. `useReturns` counts how often you came back, and the count is the page's `key`. React throws a component away when its key changes and makes a new one.
- **Why does the analysis stay out of the headline?** At first it didn't. The button "Play it out" was there after 0.2 seconds and gone after 0.6. No test had failed, because every single part did what it should. I found it by writing down what the headline said in each moment.
- **What if you open two tabs?** Both would ask Chess.com and analyze the same games. `navigator.locks` prevents that: the first tab holds a lock while it works, and the second one sees that it is taken and does nothing (`ifAvailable`).
- **How does an analysis go on after the tab was closed?** Nothing special is saved for it. The app knows which games the last import brought and which games have an analysis. The difference is what is left to do.
- **Why is the last import saved before the page says "Done"?** "Yes" starts from it. If the button came first, a fast click would analyze the games of the import before.

## Common mistakes

- Treating "never chose" and "chose no" as the same thing, because the app does nothing in both cases. Then it asks again after every import.
- Saving a flag like "analysis was cut off". A tab that crashes can't save anything. Comparing what is there with what should be there always works.
- Testing only the end. After the analysis the old headline came back, so a test that looks at the finished page sees nothing wrong. The browser test looks at the headline on every frame.
- Using `vi.waitFor` with a pretend clock. It moves that clock a little on every look, so my first test was half a second in the future and failed.

## Try this

1. Set `ASK_AGAIN_MS` to 10 seconds. Switch to another tab and back, and watch the network panel.
2. Open the app in two tabs with the setting on "analyze". Which one shows the progress? Close it and reload the other.
3. Change `useIsChosen` to `usePref('onOpen') !== 'nothing'`. Run `e2e/import.spec.ts`. Which line fails?
4. In `useSteadyAdvice`, let `showAnalysis` be just `analyzing`. Run `e2e/win.spec.ts`. What does `data-seen` say now?
