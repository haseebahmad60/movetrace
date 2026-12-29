# 04. Importing games from Chess.com

## What it does

You type a Chess.com username, pick time controls and dates, and the app downloads those games straight into your browser's database. You can add several accounts. Pressing "Import newest games" later only adds games you don't have yet (note 37).

## How it works, step by step

1. Chess.com's public API has one URL that lists a player's monthly archives: `https://api.chess.com/pub/player/<name>/games/archives`. It returns a list of URLs ending in `/YYYY/MM`.
2. `archivesInRange()` drops months outside your date range just by reading the URL, so we never download months we don't need.
3. `importChessCom()` walks the months newest first. For each month it downloads all games, converts each with `fromChessCom()`, and drops games that are the wrong time class, outside the dates, or already stored.
4. It is an async generator (`async function*`). It `yield`s one batch per month. The web app saves each batch as soon as it arrives, so progress shows up live and a failure in month 10 doesn't lose months 1 to 9.
5. `fromChessCom()` turns Chess.com's format into our `Game`: which color you played, win/loss/draw from your side, opponent, ratings, ECO code. Variant games (Chess960 and so on) return null because chess.js and our analysis assume normal chess.
6. All requests go through one `PoliteFetcher`.

## Rate limiting (PoliteFetcher)

Chess.com's rule is simple: requests made one after another are fine, parallel requests may get `429 Too Many Requests`. So `PoliteFetcher`:

1. Queues requests. Each new request is chained onto the previous one's promise (`this.queue.then(...)`), so only one is ever in flight, even if three parts of the app call it at once.
2. Waits at least 250 ms between the start of two requests.
3. On a 429 or a 5xx error, waits and retries: 1 s, 2 s, 4 s, 8 s (exponential backoff). A 404 is not retried, because asking again won't help.

The fetch function, sleep function and clock are passed in through the constructor. Production uses the real ones; the tests pass fakes, so a test of "waits 2 seconds" finishes instantly and never touches the network. That's called dependency injection.

## Files to read, in this order

1. `packages/core/src/rate-limit.ts`: `PoliteFetcher`
2. `packages/core/test/rate-limit.test.ts`: see how the fake clock works
3. `packages/core/src/chesscom.ts`: `archivesInRange`, `fromChessCom`
4. `packages/core/src/import.ts`: `importChessCom`
5. `apps/web/src/games/importer.ts`: saves batches with Dexie and records the account
6. `apps/web/src/games/ImportPage.tsx`: the form

## Behind the scenes

- The browser can call Chess.com directly because Chess.com sends `Access-Control-Allow-Origin: *` (CORS). No server of ours is involved, which keeps hosting free.
- Our page sends COEP `require-corp`. That would block a cross-origin request without CORS. Chess.com's CORS header makes it allowed.
- Game ids are `chesscom:<number from the game URL>`. The prefix leaves room for Lichess later without id clashes.
- The test fixture (`packages/core/test/fixtures/chesscom-month.json`) is four real games with the opponents' names replaced.

## Common mistakes

- Using `Promise.all` over all month URLs. Fast, but that's exactly the parallel burst that gets 429s.
- Forgetting that `end_time` is in seconds; JavaScript dates use milliseconds.
- Matching the username case-sensitively. Chess.com usernames are case-insensitive.

## Try this

1. In `rate-limit.test.ts`, change `minGapMs` to 500 in one test and predict the new `starts` array before running it.
2. Make a 404 retry too. Which test fails? Why is not retrying the right behavior?
3. Add a `'chess960'` filter option. What else in the app would break if variant games got through?
