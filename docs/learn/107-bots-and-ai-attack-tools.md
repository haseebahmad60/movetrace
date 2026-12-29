# 107. Bots and AI attack tools

Decisions D-540 to D-545. Read note 93 first.

## What it does

An AI attack tool (ARTEX is a known one) does what a human attacker does, only faster and without getting tired. It reads the public code, lists every address, looks for leaked keys, tries passwords, and reads the answers to choose the next step. It has no magic. If a door is closed, it is closed for the machine too. But a mistake that a human would find in a month is found in an hour.

| What the tool tries                        | What stops it                                                |
| ------------------------------------------ | ------------------------------------------------------------ |
| Going straight to the API, past Cloudflare | 403 without the secret of our own proxy                      |
| Trying made-up paths                       | Cloudflare forwards only real ones, and probing gets a pause |
| Passwords leaked from other sites          | They are refused when you choose them                        |
| Thousands of sign-ups from many addresses  | A limit for the whole site                                   |
| A stolen login cookie                      | Deleting and passwords need proof                            |
| A stolen code of a Google login            | PKCE and the nonce                                           |
| A poisoned package                         | Three days of waiting, a lock file, a weekly check           |

## A request, step by step

1. Cloudflare looks at `_routes.json`. `/api/admin` isn't in it, so the 404 page answers and our code never runs.
2. The Pages Function adds the visitor's address and the secret, and asks the API.
3. The first `onRequest` hook in `app.ts` checks the secret, then whether this address is paused.
4. The rate limit counts. Then the session cookie is looked up, and `requireUser` answers 401 to strangers.
5. Only now the body is read. That is why these hooks are `onRequest` and not `preHandler`.
6. After the answer, `onResponse` counts a 400, 403 or 404 for this address.

## How a password is checked without telling it

We hash the password with SHA-1 and send the first 5 of 40 characters. The service answers with every leaked hash that starts like that. We look for ours in the list. The service can't tell which one we wanted, or if it was there. This is called k-anonymity. SHA-1 is too weak to store passwords, but nothing is stored here.

## Files to read, in this order

1. `apps/api/test/bots.test.ts`: each test is one attack
2. `apps/api/src/app.ts`: the two hooks at the top of `buildApp`
3. `apps/api/src/probes.ts`, `leaked.ts` and `limits.ts`
4. `apps/api/src/routes/auth.ts`: `isOwner` and `roomForAccount`
5. `apps/api/src/routes/google.ts`
6. `pnpm-workspace.yaml` and `.github/workflows/security.yml`

## Common mistakes

- Hiding the API's address and calling that safe. The code is public, so the address is too.
- Blocking by the name a tool sends (its user agent). It can be changed in one line.
- A check that exists only in the page, such as typing your email. A bot never opens the page.
- Counting 401 as probing. Every visitor without an account gets one.

## What is still open

- Nobody can promise that a site can't be hacked. A flood from very many addresses can use up the free plans for a day. Training still works then for everyone who has the app open or saved.
- The pause is kept per copy of the API and is gone when a copy stops.

## Try it yourself

1. Take `/api/settings` out of `_routes.json` and run the API tests.
2. Change `onRequest: requireUser` to `preHandler: requireUser` on `/api/sync/games`. Which test fails, and with which status?
3. Let `isRefusal` count 401 too. Which test tells you why that is wrong?
