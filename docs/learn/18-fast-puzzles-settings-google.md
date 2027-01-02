# 18. Fast puzzles, the Settings page, and Sign in with Google

> Changed on Jan 2, 2027: `shuffledOrder` is `newestFirst` now. See [note 141](141-new-puzzles-from-the-phone.md).

Haseeb tried the live app with his 2,154 games and reported three things: puzzles took forever to load, account settings were hard to find, and there was no Google sign-in.

## Part 1: why puzzles were slow

### What happened

Opening Puzzles ran `loadPuzzleQueue` (today in `apps/web/src/puzzles/puzzle-queue.ts`). It did three slow things:

1. **Deja vu first.** It waited for `loadDejaVu`, which replayed every game's PGN with chess.js to get its positions. About 5 ms a game, so 10 seconds for 2,000 games, on the main thread, every time the counts changed.
2. **A cubic shuffle.** `shuffledOrder` (core) picks puzzles so no two from one game come within 10 of each other. For each pick it filtered all remaining puzzles, and for each of those it counted the puzzles left in its game. That's n × n × n steps. With 3,500 due puzzles: about 40 billion. It never finished.
3. **All of them.** It shuffled every due puzzle, though a session uses a few dozen.

### The fixes

1. `shuffledOrder` keeps a map of "puzzles left per game" and "where each game was last used", updated after each pick. Now each pick is one pass: n × n in total.
2. `sampleWeighted` (core) picks at most 300 due puzzles first, heavier (worse) mistakes more likely. It gives each puzzle the key `random ^ (1 / weight)` and keeps the 300 largest. That's a known trick (Efraimidis and Spirakis) that does a weighted sample in one pass and a sort.
3. Position keys are cached per game in IndexedDB (`gameKeys` table, Dexie version 4). Analysis saves them for free, since it replays the game anyway. Games that were never analyzed get replayed once in a Web Worker (`apps/web/src/data/keys.worker.ts`), 100 at a time, so the page never freezes. Since D-632 our own reader does that about 30 times faster than chess.js (note 130).
4. Puzzles waited at most half a second for deja vu. Since D-470 they don't wait at all: the worker finds the repeated positions, and the queue uses its last answer (note 94).

Result, measured in a Playwright test with 2,000 games and 3,500 mistakes: over 2 minutes with nothing on screen before; under 1 second after.

### Lesson

Code that's fine with 4 test games can be hopeless with 2,000 real ones. Test with realistic sizes, and look for loops inside loops. A unit test now fails if the shuffle gets slow again (`packages/core/test/puzzles.test.ts`, "at scale").

## Part 2: the Settings page

The page was rebuilt on Dec 24 with more settings. Note 75 describes it as it is now. This part is how it started.

The old Account page held only login and the daily goal, and its name didn't say "settings". It's now **Settings** in the nav (`apps/web/src/settings/SettingsPage.tsx`), with sections in the order people look for them:

- **Account**: Continue with Google, or email and password; Sync now, Log out.
- **Password**: change it (needs the current one), or set one on a Google-only account.
- **Training**: the daily goal.
- **Analysis**: how many Stockfish engines run at once (stored in the local `settings` table, read by `startAnalysis` in `engine/run.ts`).
- **Your data**: a link to your Chess.com usernames, "Clear this browser", "Delete my account". Both ask first, and say what is lost.
- **Support**: the Buy me a coffee link.

Old `#/account` links still work: `parseHash` in `nav.ts` maps them to `settings`.

## Part 3: Sign in with Google

### Step by step

Read `apps/api/src/routes/google.ts` with this list:

1. The Settings page asks `GET /api/auth/options`. If Google is set up, it shows **Continue with Google**, a plain link to `/api/auth/google/start`.
2. `/start` makes a random `state`, puts it in a short-lived httpOnly cookie, and redirects the browser to Google with our client id, the redirect URI, `scope=openid email` and the state.
3. The user picks a Google account. Google redirects to `/api/auth/google/callback?code=...&state=...`.
4. The callback checks the state equals the cookie. If not, someone else started this sign-in (a login CSRF), so it stops.
5. It sends the code, our client id and our **client secret** to Google's token endpoint, server to server. Google answers with an ID token (a JWT).
6. `profileFromIdToken` reads the token and checks: issued by Google, for our client id, not expired, email verified.
7. It finds the user by Google id; or else links the account with the same email; or else creates a user with no password.
8. `startSession` sets the normal session cookie, and the browser lands on `#/settings?signed_in=google`, where the page syncs like after a password login.

### Behind the scenes

- **Why not Google's button script?** The page is cross-origin isolated (COOP and COEP headers) so Stockfish can use threads and shared memory. That blocks scripts from other sites that don't opt in, like Google's. The server flow needs no script at all.
- **Why skip the JWT signature check?** The token came straight from Google's token endpoint over HTTPS, in a request our server made. The OpenID Connect spec allows skipping the signature in that case. We still check the claims.
- **The proxy.** The browser talks to the pages.dev address, and a Pages Function forwards `/api/*` to Vercel. It used to follow redirects itself, which would have sent Google's page to the proxy instead of the browser. It now passes redirects through (`redirect: 'manual'`).
- **Database.** `users.password_hash` is now nullable, and `users.google_sub` holds Google's stable user id (migration `0003_google_sign_in.sql`). We match on `sub`, not email, because an email can change.

### Files to read, in order

1. `apps/api/src/routes/google.ts` and `apps/api/test/google.test.ts`
2. `apps/api/src/routes/auth.ts` (password change, account deletion, `/me`)
3. `apps/web/src/settings/SettingsPage.tsx`
4. `apps/web/functions/api/[[path]].ts`

## Common mistakes

- Linking accounts by email without checking `email_verified`. Anyone could then take over an account by making a Google account with that email.
- Forgetting the state check. Then an attacker can log you into their account.
- Putting the client secret in the web app. It belongs only on the server, in environment variables.

## Try this

1. In `google.test.ts`, add a test where the ID token has the right audience but the wrong issuer. It should fail sign-in.
2. Change `SESSION_SIZE` to 20 and watch the puzzle page. What changes for the player?
3. Remove the `leftInGame` map from `shuffledOrder` and go back to counting in the loop. Run the "at scale" test and see it fail.
