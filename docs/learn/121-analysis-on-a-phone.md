# 121. An analysis that survives a locked phone

Decisions D-610 and D-611. Read note 06 (the Stockfish worker) first.

## What it does

An analysis takes minutes. On a phone the screen turns off after 30 seconds, and then the phone stops all code of the page. Three things help now:

1. The screen stays on while the analysis runs.
2. If you lock the phone anyway, the analysis pauses and goes on when you come back.
3. If the phone closed the page, the next visit does the games that are left.

## How it works, step by step

1. `App.tsx` calls `useScreenOn(true)` while something long runs. On a phone it asks the browser for a "wake lock".
2. The browser takes the lock back whenever the page is hidden. So we ask again when it is visible.
3. Every search has a hang guard, in case the engine never answers. It used to be one timer of 60 seconds. Now it is ten steps of 6 seconds.
4. The phone sleeps for an hour. When it wakes up, the interval rings once. That is one step, so the search has nine left and simply goes on.
5. `startAnalysis` writes the list of games and the start time to `localStorage`. The end of the run, or Stop, deletes it.
6. When the app starts, `resumeAnalysis` looks for that list. A game counts as done if its analysis is newer than the start.

## Files to read, in order

1. `apps/web/src/ui/screen-on.ts`
2. `apps/web/src/engine/engine.ts`: `guarded`
3. `apps/web/src/engine/work-clock.ts`: how long the engines really worked
4. `apps/web/src/engine/unfinished.ts`
5. `apps/web/src/engine/run.ts`: `startAnalysis`, `resumeAnalysis`
6. `apps/web/test/pause.test.ts` and `e2e/phone.spec.ts`

## Behind the scenes

- `setTimeout(f, 60_000)` means "after a minute on the clock". The clock runs on while the page is frozen. So the old guard went off right after waking up, before the engine could say a word.
- "Minutes left" had the same problem. A searching engine writes several lines a second. So `work-clock.ts` takes a silence of more than 15 seconds as a pause and leaves it out.
- Two tabs must not do the same games. The tab that runs holds a Web Lock. Another tab can't get it, so it does nothing.
- A game could crash the whole page. Then every visit would crash again. So after two visits without one finished game, the list is dropped.

## Common mistakes

- Asking for the wake lock once. After the first look at another app it is gone.
- Measuring time with `Date.now()` or `performance.now()` across a pause.
- Trusting the `freeze` event. Safari doesn't have it.

## Try this

1. In `engine.ts`, set `STEPS` to 1 and run `pnpm --filter @movetrace/web test pause`. Which test fails, and why?
2. Start an analysis, reload the page, and watch the header. Then press Stop and reload again.
3. In Chrome open `chrome://discards`, freeze the tab during an analysis, and wake it up.
