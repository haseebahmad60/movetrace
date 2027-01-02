# 141. New puzzles, from the phone's own copy

Decisions D-651 to D-656. Read note 61 (opening without internet) and note 08 (puzzles and spaced repetition) first.

## What it does

- The app answers as fast without internet as with it.
- Puzzles are new ones, from your newest games first. The ones you did are in "Repeats".
- There is less waiting between two puzzles.

## Why the offline app was stuck

There are two kinds of "no internet".

1. **Flight mode.** The phone knows there is no connection. A request fails at once, and the app takes its saved copy.
2. **A connection that carries nothing.** A weak signal, or Wi-Fi without internet behind it. The phone believes it is online. A request is sent and nothing ever comes back.

We had tested the first. In the second, the page opened from its copy, but the chess engine's file was asked from the site. Nobody answered, so no move could be judged, and after 30 seconds you saw an error.

Now `sw.ts` looks in the saved set first, for every file that belongs to this version.

## How the next puzzle is chosen

1. `distinctPuzzles` takes your mistakes and keeps one of each position. Nearly equal boards with the same best move are one.
2. Everything you ever tried is left out.
3. `newestFirst` sorts the rest: newest game first, and in one game the most expensive mistake first.
4. It walks down that list and skips a game that was used in the last 10 places. If a game has so many puzzles that they would pile up at the end, it starts with them earlier.
5. The ones you tried wait in `reviews` with a date. The session "Repeats" takes those whose date has come.

## Files to read, in order

1. `apps/web/src/sw.ts`: the `fetch` listener, then `saved`
2. `packages/core/src/puzzles.ts`: `gamesSince`, then `newestFirst`
3. `packages/core/src/scheduler.ts`: `onePerPosition`, then `distinctPuzzles`
4. `apps/web/src/puzzles/puzzle-queue.ts`: how `show` ("new", "mixed", "repeats") decides
5. `apps/web/src/puzzles/practice.ts`: `keepPracticeFiles`
6. `e2e/offline.spec.ts`: the test with a server that stays silent

## Behind the scenes

- The files have names with a fingerprint of their content, and each version has its own cache. So "copy first" can't mix two versions.
- The Lichess puzzles are in a cache of their own (`lichess-puzzles-1`). A new version of the app deletes old app files, but not these.
- A wrong try is written down when it happens, not when the puzzle ends. Otherwise you could leave, come back, and get the same puzzle as the next "new" one.

## Common mistakes

- Testing "offline" only with the switch in the developer tools. That is flight mode. Use a server that accepts a request and says nothing.
- Believing `navigator.onLine`. It says if there is a network, not if it leads anywhere.
- Comparing positions by their whole FEN. Two games with one different pawn then make two "new" puzzles.

## Try this

1. In `sw.ts`, answer `/engine/` from the site first again. Which test fails, and how long does it take to fail?
2. Set the gap in `newestFirst` to 0. Solve ten puzzles. What gives the answers away?
3. Turn on "Mix in puzzles I did". Which places in the queue are repeats?
