# 39. The opening explorer and opening insights

Haseeb asked for useful opening insights and an explorer as good as Lichess's. Decisions D-100, D-101 and D-523.

## What it does

The Openings page has three views.

- **Insights** says what to work on.
  - _Mistakes you repeat_: a move you played in two or more games that costs win chance each time, with the better move.
  - _Lines that give you trouble_ and _lines that go well_: the opponent's choices you score worst and best against, next to your usual score.
  - _Your repertoire_: your first move as White, and your answer to each first move as Black.
- **Explorer** is a board you can play any move on. It shows what was played from this position in your games, in the games of Lichess players near your level, and in master games. It also names the opening and lists your latest games from here.
- **All openings** is the report from notes 22 and 28. Its detail panel now also says how you stand after 12 moves.

## How it works, step by step

1. Each game becomes an `OpeningGame` in `loadOpeningGames`: its first 40 moves, the position before each one, your win chance at each step, and the engine's best move.
2. `buildExplorer` makes a `Map` from position to the games that reached it. The key is the position, not the moves. So 1. d4 Nf6 2. c4 and 1. c4 Nf6 2. d4 land in the same place. This is called a transposition.
3. `explorerMoves` looks one position up and groups its games by the next move.
4. `openingMistakes` lists what keeps going wrong in the first 12 moves, with the numbers of Deja vu. Note 101 explains it. (Until December 25 a function called `openingLeaks` did this with its own rules.)
5. `openingLines` compares your score in a line with your usual score. Before comparing, it adds four imaginary games that went the usual way. That pulls small samples toward "normal", so 0 out of 4 doesn't outrank 2 out of 14.
6. Names come from `opening-names.json`, a public-domain list of 3,865 positions. It loads only when you open the page.

### The Lichess part

Lichess gives its players' statistics only to logged-in users (master games answered without a login when we checked). Movetrace has no Lichess password and doesn't want one, so it uses OAuth with PKCE:

1. The browser makes a random secret (the verifier) and sends you to Lichess with only its hash.
2. You allow it on Lichess's own page. Lichess sends you back with a short code.
3. The browser swaps the code and the original secret for a token. A stolen code is useless without the secret.
4. Each explorer request carries the token. We ask for no permissions, so the token can only read public data.

Lichess allows one request at a time. `fetchReference` puts requests in a queue, waits 300 ms after your last move, keeps answers in memory, and stays silent for a minute when Lichess answers 429 (too many requests).

## Files to read, in order

1. `packages/core/src/opening-explorer.ts`, then its test
2. `apps/web/src/openings/openings.ts`
3. `apps/web/src/openings/OpeningInsights.tsx` and `OpeningExplorer.tsx`
4. `packages/core/src/lichess-explorer.ts` and `apps/web/src/openings/lichess.ts`
5. `apps/web/test/lichess.test.ts` and `e2e/explorer.spec.ts`

## Common mistakes

- Writing to the database inside a live query. Dexie refuses it. That's why a job in the worker fills in missing position keys before it reads the games.
- Showing White's score to a player who has Black. `scoreFor` always takes the color.
- Putting one shared Lichess token in the app. Anyone could copy it from the page's code, and Lichess's docs forbid it.
- Trusting the return address without checking `state`. A stranger could send you a link that logs you in to their account.

## Try this

- Change `HABIT_DROP` to 10 and see which mistakes disappear.
- Remove the four imaginary games in `openingLines` and see how the list fills with tiny samples.
- Add a "since" date to `explorerUrl` to see only recent Lichess games.
