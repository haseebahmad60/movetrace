# 129. A second device

Decisions D-630 and D-631. Read notes 100 (the check of repeated moves), 118 (sync in pictures) and 122 (engine results on every device) first.

## What it does

You have used Movetrace on your laptop for weeks. Now you open it on your phone.

1. The first page has "Log in" at the top right.
2. After the login, your next puzzle is on the home page.
3. Every page that needs your games says that they are not on this device yet. One press gets them.
4. When they are here, Deja vu knows your repeated mistakes. The phone's engine has nothing to do.

## How we found it

We made an account with thousands of puzzles on one browser and logged in on another one, in the size of a phone. Then we asked at each step: what does this person want now, and does the page offer it?

Two things were wrong. The app greeted a player of many weeks like a stranger, with sample games and an explanation of Movetrace. And after the import the phone started to search 6,446 positions that the laptop had searched before. That takes six and a half minutes on our test computer, and longer on a phone.

Each part was right by itself, and each had its tests. Only the way through all of them showed the gap. So walk the whole way from time to time, as the person who uses it.

## Who is a stranger?

`accountsWithoutGames()` in `scope.ts` answers this. It returns your Chess.com accounts that were never imported in this browser and have no games here.

| Browser                    | Accounts | Games | What the home page shows                  |
| -------------------------- | -------- | ----- | ----------------------------------------- |
| Somebody new               | none     | none  | What Movetrace does                       |
| You, on a new device       | yours    | none  | Your next puzzle, and "Import your games" |
| You, on the device you use | yours    | yours | What to train next                        |

The second line was missing before. The code only asked "Are there games?", and a new device gave the same answer as a stranger.

## The shared answers, step by step

1. The laptop's check of repeated moves ends. `startRepeatCheck` calls `syncSoon()`.
2. The sync asks the account for changes. The answer now has one more number, `repeats`: the revision of the last upload with such answers.
3. `syncRepeats(userId, latest)` compares it with `after`, the last upload this browser has read. If `latest` is bigger, it reads `GET /api/sync/repeats?depth=14&after=...` until it has all of them.
4. Then it sends what only this browser knows, 1,000 positions at a time. Each row that the account has gets the mark `shared`.
5. The server packs each upload into one row of `repeated_positions`.
6. The phone syncs, sees a number bigger than its own, and reads the rows. When its own check starts, `openRepeats` finds nothing left to search.

## Files to read, in this order

1. `apps/web/src/data/scope.ts`: `accountsWithoutGames`
2. `apps/web/src/games/FetchGames.tsx`, then who uses it: `ui/NothingYet.tsx`, `home/NextStep.tsx`, `settings/AccountSection.tsx`
3. `apps/web/src/account/repeats.ts`: the whole exchange in 60 lines
4. `apps/api/src/routes/repeats.ts`
5. `apps/web/test/sync-repeats.test.ts` and `apps/api/test/sync-repeats.test.ts`
6. `e2e/dejavu.spec.ts`: "what one device found out about them, the next one takes from the account". Its phone has no engine at all, so the answers can only come from the laptop.

## Behind the scenes

- **Why one row per upload?** Nobody asks for a single position. A device wants everything after the last thing it has. So a row is a package, and the revision is its number.
- **Why does the read never cut a package?** The answer holds whole uploads, up to 5,000 positions. `after` can then be a revision. If a package was cut, the device would need a second number for the place inside it.
- **Why is there no error when the account is full?** The answers are a shortcut. Without them a device searches by itself, as before. An error would stop the sync of puzzles, and those can't be found again.
- **Why the depth?** An answer at depth 14 and one at depth 18 are different answers. If the app searches deeper one day, it asks for 18, gets nothing, and searches again. Old browsers still find theirs.
- **The app and the server don't go live together.** An older server sends no `repeats`. Then `syncRepeats` isn't called, and nothing breaks.
- **Why must you press for the games?** Thousands of games are up to 50 MB, and a phone may be on mobile data. The first import of an account has always been your decision (D-346).

## Common mistakes

- Asking "is the list empty?" when you mean "is this person new?". Empty has more than one reason, and each needs its own words.
- Marking a row as `shared` before the server has it. If the connection breaks in between, no other device ever gets it.
- Sending what another person found. On a shared computer the answers of the last login are marked first, so they don't go to the new account (D-344). An older version of the app could ask whose data this is without marking them. So while that question is open, every sync marks them (`skipOld` in `sync.ts`).

## Try this

1. Log in with the same account in a normal and in a private window. Import in the normal one and wait for the check. Then import in the private one, with the network panel open. Which requests start with `/engine/`?
2. In `syncRepeats`, move the line that marks the rows as `shared` above the `api('POST', ...)` line. Which test in `sync-repeats.test.ts` fails, and what would a player lose?
3. In `routes/repeats.ts`, set `PAGE` to 1,000. How many requests does a new device need now for 6,446 positions?
