# 52. Error reports

Decisions D-200 to D-202.

## What it does

When something breaks for a player, we get a report with the place in the code. It holds no email, no username, no game and no IP address.

## How it works, step by step

**In the browser** (`apps/web/src/errors.ts`)

1. `watchErrors` listens for errors that nobody caught. Places that catch an error themselves call `reportError(err, 'where')`.
2. `isExpected` drops errors that are not bugs: no internet, a player name that doesn't exist, an engine we stopped.
3. `ReportLimit` lets the same error through once an hour, and 10 reports in total. One broken page can't use up the free plan.
4. `loadSdk` loads the Sentry code. This happens after the first screen, so it doesn't slow the page down.
5. `cleanEvent` builds a new report from allowed fields only. `redact` cleans the message.

**In the API** (`apps/api/src/errors.ts`)

1. Fastify's error handler in `app.ts` catches every unexpected error of a route.
2. It logs the error, waits for the report (2 seconds at most), then answers "Something went wrong".
3. Without `SENTRY_DSN` nothing is sent. Your laptop and the tests don't have it.

**One migration at a time** (`migrateAlone` in `apps/api/src/db/client.ts`)

1. After a deploy, Vercel can start two copies of the API at the same moment. Each one runs the migrations.
2. Both saw "one migration is missing" and both ran it. The second one failed: the column was already there.
3. Now each copy first asks Postgres for the same lock. The second one waits, looks again, and finds nothing to do.

**When the main file is missing** (the script in `apps/web/index.html`)

1. During a deploy, Cloudflare's servers switch to the new version one by one. For some seconds you can get the new page from one and a missing file from another.
2. The page asks for `index-a1b2.js`, that server doesn't have it, and nothing starts. Our TypeScript can't help: it is in the missing file.
3. So this script is written directly in the HTML. It waits a second and reloads, up to 3 times.

## What to read, in this order

1. `packages/core/src/redact.ts` and its test
2. `apps/web/src/errors.ts`, then `apps/web/test/errors.test.ts`
3. `apps/api/src/errors.ts`, and the error handler in `apps/api/src/app.ts`
4. `apps/api/src/db/client.ts`: `migrateAlone`

## What happens behind the scenes

- Vercel pauses the API's process after it has answered. A report that is still on its way would get stuck. That is why the API sends the report first and answers after.
- When a tab reloads itself after an update (D-195), the reason is kept in `sessionStorage` and reported after the reload. Before it, there is no time.
- The browser runs squeezed code, like `index-a1b2.js:1:4242`. A source map says which file and line that was. Sentry fetches it from our site.
- The key in the code (the DSN) is not a secret. It can only send reports, not read them.

## Common mistakes

- **Trusting the defaults.** Version 11 of the Sentry package sends cookies, headers and request bodies unless you say no.
- **Not checking the real service.** Our tests showed a clean report. The live one still had a city: Sentry adds it on its side.
- **Forgetting the message.** The fields can be clean while the text says "params: anna@example.com".
- **Reporting everything.** If "no internet" is in the list too, nobody looks at the list.
- **Loading the whole package.** `import('@sentry/browser')` brings 147 KB. `sentry.ts` names the two parts we use, and it becomes 32 KB.

## Try changing

- Remove the "params" rule in `redact.ts` and run the tests. Which ones fail, in which package?
- Write a rule that removes long file paths. Does the test "keeps what helps to find a bug" still pass?
- In `migrateAlone`, remove the lock. The tests still pass. Why? (They use one PGlite, not two copies.)
