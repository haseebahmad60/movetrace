# 10. Accounts, sessions and security

## What it does

You can create an account with email and password. After that, the server knows who you are on every request, so it can save and return only your data.

## How it works, step by step

**Sign up** (`POST /api/auth/signup` in `apps/api/src/routes/auth.ts`):

1. Zod checks the body: a valid email (lowercased), a password of 10 to 200 characters. Bad input gets a 400 with a list of what's wrong.
2. If the email exists: 409 Conflict.
3. The password is hashed with argon2id (`hashPassword` in `auth.ts`) and the user row is saved.
4. A session starts (below) and the response is 201.

**Starting a session** (`createSession`):

1. Make a random 32-byte token (`crypto.randomBytes`).
2. Store SHA-256(token) in `sessions` with an expiry 30 days out.
3. Send the token in a cookie: `httpOnly`, `SameSite=Lax`, `Secure` in production.

**Every request** (`app.ts`):

1. An `onRequest` hook rejects any POST whose `Origin` header isn't one of our sites (403).
2. A `preHandler` hook reads the cookie, hashes it, and looks up a non-expired session joined to its user. The result goes in `req.user` (or null).
3. Routes that need a login use `requireUser`, which sends 401 if `req.user` is null.

**Log in** (`POST /api/auth/login`): look up the email, verify the password with argon2, start a session. Wrong password and unknown email get exactly the same 401 response.

**Log out**: delete the session row and clear the cookie. The token is now useless even if someone copied it.

## Files to read, in this order

1. `apps/api/src/auth.ts`
2. `apps/api/src/routes/auth.ts`
3. `apps/api/src/app.ts`: the two hooks and the error handler
4. `apps/api/test/auth.test.ts`: one test per security rule
5. `apps/web/src/pages/AccountPage.tsx` and `apps/web/src/account/api.ts`

## Behind the scenes: the security choices

- **argon2id** is slow and needs lots of memory on purpose. Checking one guess takes about 50 ms, so trying billions of guesses against a stolen hash is impractical. Fast hashes like SHA-256 would allow billions of guesses per second. That's why passwords use argon2 but session tokens use SHA-256: a 32-byte random token can't be guessed anyway.
- **Same answer for wrong password and unknown email,** and for unknown emails we still run argon2 against a dummy hash. Otherwise an attacker could learn which emails have accounts, from the message or from the response time.
- **httpOnly** means JavaScript can't read the cookie. If someone injects a script into the page (XSS), it still can't steal the session.
- **CSRF** (cross-site request forgery): a malicious site makes your browser send a POST to our API, and the browser attaches your cookie. Two defenses: `SameSite=Lax` cookies aren't sent with cross-site POSTs, and the Origin check rejects requests from other sites. Also, our routes only accept JSON bodies, and a plain HTML form can't send JSON.
- **Authorization** (not authentication): logged in isn't enough; you may only touch your own rows. Every query that reads or writes user data joins through `chess_accounts.user_id = <your id>`. The test "a user cannot touch another user's puzzles" in `sync.test.ts` checks this. Missing this check (called IDOR) is the most common API security bug.
- **Rate limits:** 10 login or signup attempts per minute per IP (`@fastify/rate-limit`), 300 requests per minute for everything else.
- **No stack traces to clients:** the error handler logs the details and sends "Something went wrong".

## Common mistakes

- Storing session tokens or passwords in plain text.
- Putting the session in `localStorage` instead of an httpOnly cookie (readable by any script on the page).
- Checking "is logged in" but not "owns this row".
- Different error messages for "no such user" and "wrong password".

## Try this

1. In `routes/sync.ts`, remove `eq(chessAccounts.userId, userId)` from `resolvePuzzleIds` and run the tests. Which one fails, and what attack would that allow?
2. Change `sameSite: 'lax'` to `'none'`. What would you also need to set, and why is it worse?
3. Add a "change password" route. What should happen to the user's other sessions?
