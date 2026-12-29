# 117. Migrations when you deploy

Decision D-590. Read notes 09 (migrations) and 14 (deployment) first.

## What it does

A change to the database now happens once per deploy, before the new version goes live. Until Dec 29 the API did it itself, each time a new copy of it started.

## How it works, step by step

1. A push to `main` starts a build on Vercel. `apps/api/vercel.json` has the command: `pnpm build && pnpm db:migrate`.
2. `pnpm build` makes the bundle. If that fails, `&&` stops here and the database is not touched.
3. `pnpm db:migrate` runs `src/db/migrate.ts`. Drizzle looks in its own table which SQL files from `apps/api/drizzle` have run, and runs the missing ones.
4. If a migration fails, the script ends with an error, so the build fails. Vercel then doesn't publish the new version. The old one stays live.
5. If all is well, Vercel sends visitors to the new version. When a copy of the API starts, it only connects and answers.

A build for a pull request (a "preview") runs the same command. There `VERCEL_ENV` is `preview`, and the script stops before it connects.

## Why not at the start of the API, as before?

|                               | At the start of each copy        | As a step of the deploy  |
| ----------------------------- | -------------------------------- | ------------------------ |
| Two copies at the same moment | Need a lock (D-201)              | There is only one build  |
| A migration that fails        | The live API answers 503         | The old version goes on  |
| The first visitor after sleep | Waits for the migration check    | Waits only for the start |
| Who has to know about it      | Anyone who reads the server code | Anyone who reads a build |

The old way is fine for one server that never sleeps. `server.ts` still does it, for Docker and for your laptop.

## The rule that comes with it

For a minute the old code runs on the new database. So a migration may only add (a table, a column that can be empty, an index, a row) or loosen a rule.

To rename a column you need three deploys:

1. Add the new column. The code writes both.
2. Copy the old values. The code reads only the new one.
3. Drop the old column.

People call this "expand and contract". All 12 migrations so far do that. Number 0003 is the only one that loosens: `password_hash` may be empty, for people who sign in with Google.

## Files to read, in this order

1. `apps/api/vercel.json`
2. `apps/api/src/db/migrate.ts`
3. `apps/api/test/migrate.test.ts`: it runs the script in a process of its own, as the build does
4. `apps/api/src/vercel.ts`: what is left for the start
5. `apps/api/src/server.ts`: the same job for Docker

## Common mistakes

- Migrating before the build. A typing error in the code would then leave you with a changed database and no new version.
- Giving previews the address of the live database. Anyone's pull request could then change it.
- Thinking that a rollback also takes the database back. Vercel's rollback only brings back old code. That is one more reason to only add.

## Try this

1. Break a line of SQL in a new migration and run `DATABASE_URL=pglite://.try pnpm --filter @movetrace/api db:migrate`. Then run `echo $?` (in PowerShell `$LASTEXITCODE`). What would Vercel do with that number?
2. Swap the two halves of the build command. Which test fails?
3. Plan how to rename `games.opponent` to `opponent_name` without a minute of errors. Write down each deploy.
