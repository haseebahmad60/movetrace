# 80. Two Chess.com accounts, kept apart

Decisions D-360 and D-361. Read notes 59 (whose game, whose move) and 20 (the sync queue) first.

## What it does

You can import several Chess.com accounts. The app shows one at a time: its games, stats, puzzles, openings and deja vu. You switch in the bar at the top.

## What was wrong before

The games were never mixed up in the database. Each game always knew its account. The filter in the header existed too, but it started at "All accounts". So after a second import every page added both accounts together, and nothing on the page said so.

## How it works, step by step

1. You import `haseebis`. When it is done, `startImport` calls `showImported('haseebis')`.
2. `scope.ts` saves the name in localStorage and tells everyone who listens.
3. `App` has the account in the React `key` of the page. A new key means a new page, so every loader runs again.
4. The loaders call `scopedGames`, `scopedMistakes` or `scopedAttempts`. These leave out the other account.

The saved choice has three forms: a name, `*` for all accounts, or nothing. Nothing means that you never chose. Then `chooseAccount` takes the account with the most games.

### On a new device

After a login the puzzles come back, but the games don't. A puzzle finds its account through its game, so this didn't work. Now the server sends the name with each puzzle.

## Files to read, in this order

1. `apps/web/src/data/scope.ts`
2. `apps/web/src/App.tsx`: `AccountPicker`, and the `key` of `ErrorBoundary`
3. `apps/web/src/games/import-run.ts`: `showAfterImport`
4. `apps/web/src/account/sync.ts`: `pullChanges` and `accountsUnknown`
5. `apps/web/test/scope.test.ts` and `e2e/accounts.spec.ts`

## Behind the scenes

- **Why are level and streak shared?** They count your work, and you are one person. The Practice page says so when you have two accounts.
- **Why do Import and Settings keep the same key?** Both can change the account. With a new key their answer ("Done. 12 new games") would be gone at once. The browser test for Settings found this bug.
- **Why read the normal changes first, and then everything again?** The server names a deleted puzzle only to a browser that goes on from its last position. Starting over first would miss those.

## Common mistakes

- Using `db.games` or `db.mistakes` in a new report. Use the functions in `scope.ts`, or the accounts mix again.
- Reading "nothing saved" as "all accounts". Before D-360 the two looked the same, so a player who never chose got the mix.

## Try this

1. In `App.tsx`, take `account` out of the `key`. Switch the account on the Games page. What stays the same?
2. In `chooseAccount`, remove the `sample` filter. Run `pnpm --filter @movetrace/web test scope` and read which test fails.
3. Import two accounts and open Progress, Practice. Which numbers change when you switch, and which don't?
