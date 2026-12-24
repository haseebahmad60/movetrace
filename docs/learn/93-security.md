# 93. How Movetrace defends itself

Decisions D-450 to D-453. Read notes 10 (auth) and 58 (sync and sessions) first if you have not.

## What it does

No website is impossible to hack. The goal is that an attack costs a lot, and that one mistake does not open everything. So there are several walls, one behind the other.

| Attack                              | What stops it                                                                            |
| ----------------------------------- | ---------------------------------------------------------------------------------------- |
| Stealing the database to log in     | Passwords are argon2 hashes, session tokens are stored as SHA-256                        |
| Guessing passwords                  | A limit per address and a limit per account                                              |
| Using someone else's email first    | The first Google login removes the old password and all logins                           |
| Reading another player's data       | Every query joins on the logged-in user's id                                             |
| SQL injection                       | Drizzle sends values apart from the SQL text                                             |
| Running code in the page (XSS)      | React escapes text, links must be https, and the Content-Security-Policy blocks the rest |
| Sending a request from another site | SameSite cookie and the Origin check (CSRF)                                              |
| Showing the app inside a fake page  | `frame-ancestors 'none'`                                                                 |
| Filling the database                | A maximum per account                                                                    |
| A hacked library or build step      | Lock file, pinned actions, a key that can only read                                      |

## A password guess, step by step

1. `POST /api/auth/login` arrives. The limit per address counts first.
2. `mayGuess` adds one to the counter of this email in the `rate_limits` table. The key is a keyed hash, so the table holds no emails.
3. More than 10 in 15 minutes: the answer is 429, and the password is not even looked at.
4. Else argon2 checks the password. If it is right, the counter is deleted.

The guess is counted **before** the check. If it were counted after, 100 guesses sent at the same moment would all see "0 so far".

## The Content-Security-Policy

It is one header. It tells the browser what this page may load and run. If an attacker gets `<img onerror="...">` into the page, the browser refuses to run it.

`index.html` has one small script inside. The policy names it by the hash of its text. Change one letter and the hash no longer fits, so `apps/web/test/headers.test.ts` tells you the new one.

## Files to read, in this order

1. `apps/api/test/attacks.test.ts`: each test is one attack
2. `apps/api/src/rate-limit.ts`: `passwordGuesses`, then `mayGuess` in `routes/auth.ts`
3. `apps/api/src/routes/google.ts`: the callback
4. `apps/api/src/app.ts`: `rateLimitKey`, the headers, `originVerdict`
5. `apps/web/public/_headers`, then `e2e/security.spec.ts`

## Common mistakes

- Limiting only by IP address. An attacker can rent thousands.
- Giving a different answer for an unknown email. That tells who has an account.
- Trusting an email that nobody confirmed.
- Adding `'unsafe-inline'` to `script-src` because something was blocked. That switches the policy off.

## What is still open

- Sign-up says when an email already has an account. Hiding it needs emails.
- There is no password reset yet.
- The accounts at GitHub, Google, Cloudflare, Vercel and Neon control everything. Two-step login there matters more than any code here.

## Try it yourself

1. In `rate-limit.ts`, let `count` always return `null`. Which tests fail?
2. Add a space to the script in `index.html` and run the web tests.
3. Remove `https://lichess.org` from `connect-src`. What breaks, and where do you see it?
