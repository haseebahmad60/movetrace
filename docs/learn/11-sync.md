# 11. Offline-first sync

Note 118 shows the whole sync as pictures.

## What it does

Everything is saved in the browser first. When you're logged in, the app sends your mistakes and puzzle progress to the server. On a new browser, logging in brings them back.

## How it works, step by step

1. **Queue on write.** When a game is analyzed (`analyzeGame`) or a puzzle is tried (`recordAttempt`), the same Dexie transaction also adds an item to `syncQueue`: `{ kind: 'game' | 'review' | 'attempt', payload }`. Because it's the same transaction, the data and its queue item are saved together or not at all.
2. **Send.** `syncNow()` in `apps/web/src/account/sync.ts` reads the queue:
   - Games first, grouped by Chess.com account, 100 per request, each with its mistakes: `POST /api/sync/games`.
   - Then reviews and attempts, 500 per request: `POST /api/sync/progress`.
   - Items are deleted from the queue only after the server confirmed them by id. If the network fails halfway, the rest stays queued for next time. Since Dec 2026 sync also runs by itself; see note 20 for the details.
3. **Server side** (`apps/api/src/routes/sync.ts`): validate with Zod, then upsert everything in one transaction. Puzzle ids from the browser look like `chesscom:<game id>:<ply>`; the server turns them into its own mistake ids with a join that also checks ownership. Unknown ids are skipped, and their client ids come back in `skippedIds` so the browser keeps them.
4. **Pull.** After sending, `pullChanges()` calls `GET /api/sync/changes` a page at a time and adds what this browser doesn't have. Note 58 explains the pages and what happens when two devices changed the same puzzle.
5. **Same-site API.** The browser calls `/api/...` on its own address; Vite (dev) or a Cloudflare Pages Function (production) forwards it to the API. See decision D-018.

## Files to read, in this order

1. `apps/web/src/account/sync.ts`
2. `apps/web/src/engine/analyze.ts` and `apps/web/src/puzzles/puzzles.ts`: where items are queued
3. `apps/api/src/routes/sync.ts`
4. `apps/api/test/sync.test.ts`
5. `apps/web/functions/api/[[path]].ts`: the production proxy

## Behind the scenes

- **Idempotent** means doing it twice has the same effect as once. Upserts make game sync idempotent, and the unique index on (user, mistake, attempted_at) makes attempt sync idempotent. So retrying a sync that half-worked is always safe.
- **Why games before progress:** a review points at a mistake row. If the mistake isn't on the server yet, there's nothing to point at.
- **What's not synced:** the moves of your games and deep scans. They're big and can be made again. (Engine results do sync since D-612, note 122.) After a pull, puzzles still work because each mistake carries its position, best move, win chance and the engine's two lines (D-278).

## Common mistakes

- Deleting queue items before the server confirms.
- Sending everything in one giant request (request size limits, long transactions).
- Trusting ids from the client without the ownership join.

## Try this

1. Analyze a game while the API is stopped, then start it and press "Sync now". What's in `syncQueue` before and after? (Dev tools > Application > IndexedDB.)
2. What happens if a review is synced before its game? Find the code that handles it.
3. Design a "server wins" rule for reviews. What information would you need on both sides? Then compare it with note 58.
