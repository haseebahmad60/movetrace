# 20. Reliable sync and engines that can't hang

Two reliability fixes from the Dec 2026 review: sync never drops progress, and a broken Stockfish worker can no longer freeze the analysis. Decisions D-038 and D-039.

## What it does

- **Sync** sends your puzzle results by itself a few seconds after you solve something, and again when you come back online. If the server can't store a result yet (its game isn't there), the result stays in the browser and goes through later. The header shows "Synced", "3 to sync", "Syncing..." or a warning.
- **Analysis** survives a worker that crashes, hangs or never starts. The broken worker is replaced, the game is tried again, and a game that still fails is listed with the reason.

## The bug that started it

`syncNow()` sent reviews and attempts in batches of 500. The server answered `{ saved, skipped }`, and the client then deleted the whole batch. Skipped rows (a puzzle whose game the server didn't have) were simply gone. This is the classic "delete before you know it's saved" bug.

## How sync works now, step by step

1. **Queue.** `queueSync(kind, payload)` adds a row to `syncQueue` and calls `scheduleSync()`, which starts an 8-second timer (restarted by every new change: a debounce).
2. **Single flight.** When the timer fires, `syncNow()` runs. If a sync is already running, the caller waits for it and then one more run happens, shared by everyone who asked meanwhile. `navigator.locks.request('movetrace-sync', ...)` makes other tabs wait too.
3. **Games first.** Game rows go 100 per request. After each request, only the rows read for that request are deleted. A game analyzed again meanwhile has a newer row, which stays.
4. **Progress.** `planProgress()` turns the rows into what to send: the newest review per puzzle (older ones ride along and are deleted with it), and each attempt once even if it was queued twice. Every item carries `clientId` = its row id.
5. **Server.** `POST /api/sync/progress` stores what it can in one transaction and answers `savedIds` and `skippedIds`. Attempts are unique per (user, mistake, time), so a repeat is "saved" without a second row. A review only replaces one with an older `updated_at`.
6. **Skipped rows stay.** For each skipped puzzle, `queueMissingGames()` queues its game if this browser has it, and the sync runs a second pass: games, then progress again.
7. **Errors.** A failed request deletes nothing. Auto-sync retries after 30 s, 1 min, 2 min, up to 10 min. A 401 means the session ended: auto-sync stops and Settings asks you to log in.

## How the engine stays safe, step by step

1. `Engine` wraps every request/response exchange in `guarded()`: a timer, plus a `failCurrent` function that `kill()` calls.
2. `kill()` marks the engine dead, terminates the worker and rejects whatever was waiting. Later calls reject at once.
3. The worker's `onerror` and `onmessageerror` call `kill()`. Messages that aren't text are ignored.
4. `analyzeGames()` runs one loop per engine slot. On an `EngineError` with `recoverable: true` (crash, hang) it starts a new engine and tries the game again. After 2 tries the game is marked failed.
5. Stop aborts a signal; the listener terminates all engines, so the current game ends at once. It isn't counted as failed.

## Files to read, in this order

1. `apps/web/src/sync.ts`: `syncNow`, `planProgress`, `sendProgress`, `queueMissingGames`, `scheduleSync`
2. `apps/api/src/routes/sync.ts`: the progress route and `setWhere` on the review upsert
3. `apps/web/test/sync.test.ts`: a fake server with the same rules
4. `apps/web/src/engine/engine.ts`: `guarded`, `kill`
5. `apps/web/src/engine/analyze.ts`: `analyzeGames`, `startEngine`
6. `apps/web/test/engine.test.ts`: a fake worker that hangs, crashes or stays silent on purpose

## Behind the scenes

- The web app now has its own unit tests. `fake-indexeddb` gives Dexie an in-memory IndexedDB in Node, so the real sync code runs against a real (fake) database and a stubbed `fetch`.
- `setWhere` in Drizzle becomes `ON CONFLICT ... DO UPDATE ... WHERE puzzle_reviews.updated_at <= $new`. If the condition is false, the row is left alone.
- The engine now also keeps the principal variation (`pv`), up to 8 moves. Mistakes store the best line and the opponent's refutation. Phase 2 uses them to explain mistakes.

## Common mistakes

- Deleting by "everything I sent" instead of "what the server confirmed".
- Deleting by kind or game id instead of the exact row ids you read (a row added during the sync gets deleted unsent).
- A `Promise` that only resolves on a message: if the message never comes, nothing ever happens. Always pair it with a timeout and an error path.
- Retrying a failure that isn't temporary (a broken PGN): it fails the same way every time.

## Try this

1. In `sync.test.ts`, make the fake server skip every second attempt. Which rows are left in the queue?
2. Change `MAX_TRIES` to 1 and run `engine.test.ts`. Which test fails, and why?
3. Open two tabs, solve a puzzle in each within 8 seconds, and watch the Network tab. How many sync requests run at the same time?
