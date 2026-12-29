# 75. The Settings page

Decisions D-340 to D-346. Read notes 18 (Google sign-in) and 20 (the sync queue) first.

## What it does

One page with everything you can change, in six sections. A change counts right away. New on it are the look of the board, getting new games when the app opens, removing one Chess.com account, and logging out your other devices.

## What was wrong before

I pressed every button of the old page and looked at what was saved afterwards. Four things were wrong:

1. You log in to a second account in the same browser. The page says "Everything is synced", and the second account has no puzzles.
2. "Clear this browser" left you logged in. The next visit brought the puzzles back.
3. Without internet the page showed a login form, although you were logged in.
4. The answer to every button came in the Account box at the top. After "Delete my account" at the bottom, nothing seemed to happen.

## How it works, step by step

### A switch

1. You switch off "Dots on possible moves". `AppearanceSection` calls `setPref('moveDots', 'off')`.
2. `prefs.ts` writes it to localStorage and tells everyone who listens.
3. Every component with `usePref('moveDots')` renders again: the switch, and the board beside it.
4. `Board.tsx` passes the new value to chessground, which draws the board.
5. Other open tabs get a `storage` event from the browser, and their boards follow.

### Who is logged in

`login.ts` holds one value with four possible states: checking, unreachable, out and in. `checkLogin` asks the server (`GET /api/auth/me`):

- It answers with a user: you are in.
- It answers 401: you are out. If this browser was logged in before, the page says that your login has ended.
- It doesn't answer: unreachable. You may well be logged in, so the page says that the server is silent and shows no login form.

### Whose data this is

1. Each login calls `loggedInAs(user)` in `sync.ts`. It compares the user with `syncUser`, the last one here.
2. The same user, or an empty browser: nothing to ask.
3. Somebody else: the queue is emptied and the old email is saved as `syncOther`. Settings sees it and asks.
4. "Add them to this account" calls `queueEverything`. All games, tries and dates go into the queue again. "Leave them out" only forgets the question.

### Taking things out

`removeAccount` and `clearBrowser` in `remove-data.ts` follow one rule: the server goes first. If it can't be reached, nothing is deleted here either, so the two never end up half done.

For one Chess.com account:

1. A sync sends what still waits.
2. The server removes the games and says which ones they were.
3. This browser removes the same games, their analysis and their puzzles in one transaction. The tries stay.

## Files to read, in this order

1. `apps/web/src/settings/parts.tsx`: `Row`, `useAction`, `Question`
2. `apps/web/src/settings/SettingsPage.tsx`
3. `apps/web/src/settings/prefs.ts`, then `AppearanceSection.tsx` and `BoardPreview.tsx` in `settings`
4. `apps/web/src/account/login.ts`, then `AccountSection.tsx`
5. `apps/web/src/account/sync.ts`, from `lastLogin` to `accountDeleted`
6. `apps/web/src/settings/remove-data.ts`
7. `apps/api/src/routes/sync.ts`, the `DELETE` route, and `apps/api/test/remove-account.test.ts`
8. `apps/web/src/games/import-on-open.ts`. Note 105 explains it.

## Behind the scenes

- **Where is a setting saved?** It depends on who needs it. A board needs its colors before it first shows, so those are in localStorage, which answers at once. The number of engines is read when an analysis starts, so IndexedDB is fine. The daily goal decides your streak on every device, so it also goes to your account.
- **Why is there an empty line in every row?** `Result` always renders its `<p role="status">`. A screen reader only reads out changes in an element that it already knows. An element that arrives together with its text is often skipped.
- **Why does a question take the focus?** If you use the keyboard, you would otherwise not notice that something opened. Escape closes it, and the focus goes back to the button.
- **Why did removing need two indexes?** When a puzzle is deleted, Postgres has to find the reviews and tries that point to it. Without an index it reads the whole table, once for each puzzle. With 3,000 games that was 2.2 seconds, and now it is 0.13.
- **How does the page know which section you are reading?** On every scroll it takes the last section whose top is in the upper third of the window. "About" is too short to get there, so a section you clicked stays marked until you scroll away from it.

## Common mistakes

- Reading "no answer" as "no". A server that is silent hasn't said that you are logged out.
- Reading an empty queue as "all is saved". It is saved in the account that emptied the queue. Another account knows nothing of it.
- Deleting rows that something else is counted from. Without the tries, the streak would be gone.
- Asking twice at the same time. I had this bug while building the page: the first check found that the login had ended and said so, a second one a moment later found nobody logged in, and the message was gone. Now `ended` stays until you log in again.

## Try this

1. Open Settings in two windows side by side and change the board in one. Which line in `usePref` makes the other one follow?
2. In `checkLogin`, set the state to `out` in the `catch`. Run `pnpm --filter @movetrace/web test login` and read which test fails.
3. Add a fifth board. You need `prefs.ts`, `board-colors.css` and `AppearanceSection.tsx`. Then look at the last move, the dots and the arrows on it, in both themes.
4. In `loggedInAs`, remove `db.syncQueue.clear()`. What would reach the second account before you have answered the question?
