# 122. Analyzed on every device

Decision D-612. Read note 58 (reading changes in pages) and note 118 (sync in pictures) first.

## What it does

You analyze your games on the laptop. On the phone you log in and import the same games. They are analyzed already, with the same accuracy and the same mistakes. The phone's engine has nothing to do.

## How it works, step by step

1. The laptop finishes a game and puts it into the sync queue, as before.
2. `sendGames` now adds `analysis`: the depth, and for each position a score and a line, like `[30, "e2e4 e7e5"]`.
3. The server checks every value, packs the text with deflate and saves it in `game_analyses`. The mistakes are saved in the same transaction.
4. The phone syncs. `/api/sync/changes` tells it which games have results, not the results. The phone notes that in the table `serverAnalyses`.
5. The phone imports the games from Chess.com. Now it has the moves.
6. `takeAnalyses` looks which games are both here and on the list. It asks `/api/sync/analyses` for them, 100 at a time, the newest first.
7. It saves them as if the engine had just run, and takes them off the list.

An account from before this update has games on the server without results. `queueOldAnalyses` sends those once.

## Files to read, in order

1. `packages/core/src/pack.ts`: the short form
2. `apps/api/src/analyses.ts`: the check and the packing
3. `apps/api/src/db/schema.ts`: `gameAnalyses`
4. `apps/api/src/routes/sync.ts`: the upload, `selectAnalyses`, and the route `/api/sync/analyses`
5. `apps/web/src/account/analyses.ts`
6. `apps/api/test/sync-analyses.test.ts`, `apps/web/test/sync-analyses.test.ts`, and the last test in `e2e/sync.spec.ts`

## Behind the scenes

- **The time of the analysis is the name of its version.** The game, its mistakes and its results have the same `analyzedAt`. If two times differ, they don't belong together.
- **The order matters.** A device skips mistakes of an analysis it already has. So it must read the mistakes first. The server reads the list of results before the mistakes, so nothing on the list is newer than the mistakes it sends.
- **An old version of the app doesn't know about results.** If it sends a newer analysis, the stored results are out of date, and the server deletes them.
- **Room.** 5,000 games take 7 MB in Postgres. The free database has 500 MB. There is a limit per account, and results are the first thing left out when the database gets full.

## Common mistakes

- Unpacking bytes from a visitor. See "zip bomb" in the glossary.
- Fetching results for all games on the list. Without the moves they are of no use, and pages that count analyses would be wrong.
- Believing that an empty queue means everything is on the server. It means what the server knew how to store at that time.

## Try this

1. Log in with the same account in a normal and a private window. Analyze in one, import in the other.
2. In `takeAnalyses`, remove the check `a.analyzedAt !== w.analyzedAt` and run `pnpm --filter @movetrace/web test sync-analyses`. Which test fails, and what would a player see?
3. In the browser's dev tools open IndexedDB, `serverAnalyses`, before and after the import.
