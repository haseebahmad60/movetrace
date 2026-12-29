# The ten decisions that shaped Movetrace

[decisions.md](decisions.md) has more than 230 entries, and most are small. These ten decide how the app is built. Read them first, and look up the rest when you need it.

## 1. The engine runs in the player's browser

An analysis is thousands of positions per hundred games. On a server that costs money for every player. In the browser it costs nothing, and the games stay with the player. The price: the laptop sets the speed, and the engine uses a small network that misses about 1 real mistake in 5.
**Read:** D-012 (one engine per core, one game per engine), D-524 (a quick look, then a close one). `apps/web/src/engine/`

## 2. A mistake is a drop in win chance, not in pawns

Losing two pawns at +9 changes nothing. At 0 it loses the game. So each score becomes a win chance first. A drop of 20 points is a mistake, 30 a blunder. Decided positions are skipped.
**Read:** D-010, D-011. `packages/core/src/eval.ts`, `classify.ts`

## 3. Chess logic knows nothing about where it runs

`packages/core` has no browser, server or database code. The page, the workers and the API use the same functions, and most tests need no setup at all.
**Read:** D-005. `packages/core/src/`

## 4. The browser saves first, a queue sends later

Every change is saved in IndexedDB together with a queue row. A row leaves the queue only after the server names it as saved. So the app works offline, and a lost connection loses nothing. An early version deleted whole batches and did lose progress.
**Read:** D-022, D-038. [Sync in pictures](learn/118-sync-in-pictures.md)

## 5. Two devices are settled by version, not by clock

The server numbers every upload. A device says which number its review was built on. If both went on from the same one, the more careful state wins. A phone with a wrong clock can't win.
**Read:** D-260, D-261. `settleReview` in `apps/api/src/routes/sync.ts`

## 6. The browser talks to one address only

The page is on Cloudflare and the API on Vercel. A small function on Cloudflare forwards `/api`. That keeps the login cookie on one site, so Safari accepts it and `SameSite=Lax` stops most forged requests. A shared secret proves that a request came this way.
**Read:** D-018, D-024, D-540. `apps/web/functions/api/[[path]].ts`

## 7. Logins are rows in the database, not JWTs

A row can be deleted, and then that login is over. A JWT stays valid until it expires. The table holds only a hash of the token, so a stolen database logs nobody in.
**Read:** D-019, D-197. `apps/api/src/auth.ts`

## 8. Tests use a real Postgres, inside Node

PGlite is Postgres compiled to WebAssembly. Each test file gets a fresh database with all migrations, without Docker. A mock would let wrong SQL pass.
**Read:** D-020, D-023. `apps/api/test/helpers.ts`

## 9. Deja vu checks only the positions that come back

Finding what repeats is a lookup by position key, and needs no engine. The engine then checks only positions that two or more games share. For one player that was 1,346 of 64,286, so minutes and not hours.
**Read:** D-021, D-520. `packages/core/src/repeat-check.ts`, `apps/web/src/engine/repeat-run.ts`

## 10. Free hosting, and a deploy that can fail safely

Render wanted a card, so the API runs as one function on Vercel. Functions start and stop all the time, so the database is changed by the build and not by the API. A failed migration stops the deploy, and the old version stays live.
**Read:** D-031, D-590. `apps/api/vercel.json`, `apps/api/src/db/migrate.ts`

## Which one would I change?

Number 4 and 5 together are the most code: about 2,000 lines. [Sync in pictures](learn/118-sync-in-pictures.md) ends with a simpler design and what it would cost.
