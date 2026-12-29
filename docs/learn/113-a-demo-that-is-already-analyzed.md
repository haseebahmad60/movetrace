# 113. A demo that is already analyzed

Decisions D-570 and D-571. Read notes 06 (the Stockfish worker) and 100 (Deja vu for all your games) first.

## What it does

A visitor presses "Try it with sample games". A few seconds later they are in Deja vu, with 150 games of one player and mistakes that come back again and again. No engine runs.

## Why it was needed

Deja vu is what makes Movetrace different, and it needs many games. The old demo had four. So the visitor saw puzzles, which other sites have too, and not the thing worth staying for.

## How it works, step by step

Once, on our side:

1. `build-demo.ts` reads a PGN file with games of one player from the open Lichess data.
2. It takes the last 150 games of 10 minutes and replaces the names.
3. It runs the same scan as the app (`scanGame`) and writes the engine's numbers into `demo.json`. For each mistake it also counts the good moves (`good`, note 108).

In the visitor's browser:

1. `loadDemo` gets the file.
2. For each game it works out the mistakes, position keys and tactics with `readAnalysis`. That takes milliseconds, because the engine's part is done.
3. It writes everything in one transaction, and the page goes to Deja vu.

## Files to read, in this order

1. `apps/web/src/games/demo-file.ts`: the shape of the file, `packPosition` and `unpackPosition`
2. `apps/web/src/games/demo.ts`: `loadDemo`
3. `apps/web/src/engine/analyze.ts`: `readAnalysis`, used by the demo and by a normal analysis
4. `apps/web/src/account/sync.ts`: `dropDemo`
5. `apps/web/scripts/build-demo.ts`
6. `apps/web/test/demo.test.ts` and `e2e/demo.spec.ts`

## Behind the scenes

- **Ship the source, not the result.** The slow part is in the file, and the quick part runs in the browser. So a change in our rules also reaches the demo, without a new file.
- **Dates count back.** The file says how many seconds before the newest game each one was. The newest is always from yesterday evening. With real dates the demo would look dead after a month, and "your last 30 days" would be empty.
- **One transaction.** The pages watch the database. With 150 small writes they would do their sums 150 times.
- **An impossible name.** The account is called "demo player". Chess.com names have no spaces, so it can never be somebody's account.
- **Which player?** The first one I took had few repeated mistakes, and Deja vu looked thin. So I counted repeated costly moves for 163 players and took one with a clear habit. A demo may pick a good example. It must not make one up.
- **One door to the server.** Many places put something into the sync queue. Only one takes things out and sends them. The check sits there.

## Common mistakes

- Thinking that names are all you have to remove. A link to the game or its exact time also leads to the player.
- Loading the file at every visit. It is only fetched when the button is pressed.
- Shipping data in a format of its own without a test. `demo.test.ts` packs and unpacks a position with every special case (mate, a draw, no best move).

## Try it yourself

1. Set `PART` in `demo.ts` to 150. What happens to the button while the demo loads?
2. Write to the database after every game, not at the end. Time it.
3. Take `dropDemo` out of `runSync` and run `demo.test.ts`. Which test fails, and what would have been sent?
