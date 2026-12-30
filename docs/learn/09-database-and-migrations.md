# 09. The database: schema, Drizzle and migrations

## What it does

PostgreSQL stores what has to follow you between devices: your account, linked Chess.com usernames, game details, what the engine found, your mistakes with their tags, and what you reached in training. The moves of the games stay in the browser (IndexedDB).

## The tables

| Table            | What a row is                                                                    | Key points                                                                                  |
| ---------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| users            | one account                                                                      | `email` unique, `password_hash` (argon2)                                                    |
| sessions         | one logged-in browser                                                            | `id` is the SHA-256 of the cookie token; `expires_at`                                       |
| chess_accounts   | one Chess.com username linked to a user                                          | unique (user, platform, username)                                                           |
| games            | one game's details (no PGN)                                                      | unique (account, platform_game_id), so re-syncing never duplicates                          |
| mistakes         | one bad move                                                                     | unique (game, ply); indexes on `position_key` and `structure_key`                           |
| tags             | a motif name                                                                     | fixed list, filled by a migration                                                           |
| mistake_tags     | links mistakes and tags                                                          | composite primary key (mistake, tag): many-to-many                                          |
| puzzle_reviews   | current schedule for one puzzle                                                  | unique (user, mistake); index (user, due_at)                                                |
| puzzle_attempts  | one try at a puzzle                                                              | index (user, attempted_at); unique (user, mistake, attempted_at) so retries don't duplicate |
| game_analyses    | the engine's results for one game                                                | one packed value, because only a whole game is ever read (note 122)                         |
| training_results | one kind of result of one user: drills, games won back, Lichess puzzles, ratings | primary key (user, kind); the whole list as `jsonb` (note 128)                              |
| rate_limits      | how often one address tried to log in                                            | the key is a hash, never the address itself                                                 |
| reminders        | one browser with a daily reminder                                                | belongs to a session and goes with it (note 124)                                            |

Every foreign key has `ON DELETE CASCADE`: delete a user and everything of theirs goes with it.

## How it works, step by step

1. `apps/api/src/db/schema.ts` describes the tables in TypeScript with Drizzle (`pgTable`, `uuid`, `text`, ...).
2. `pnpm --filter @movetrace/api db:generate` makes drizzle-kit compare the schema with the last snapshot in `apps/api/drizzle/meta/` and write a new SQL file with the difference, like `0000_initial_schema.sql`. Read these files: they're plain SQL.
3. `0001_seed_motif_tags.sql` is a "custom" migration we wrote by hand to insert the tag names.
4. On the live site the build runs `pnpm db:migrate` (note 117). Locally and in Docker, `server.ts` runs `migrate()` at its start. Drizzle keeps a table of migrations it already ran and applies only new ones, in order. So every database (Neon, PGlite in tests, PGlite locally) ends up with the same schema.
5. Queries use Drizzle's builder, which looks like SQL: `db.select().from(users).where(eq(users.email, email))`. Drizzle turns it into a parameterized SQL statement.

## Files to read, in this order

1. `apps/api/drizzle/0000_initial_schema.sql`: the real SQL
2. `apps/api/src/db/schema.ts`: the same thing in TypeScript
3. `apps/api/src/db/client.ts`: connecting to Neon or PGlite
4. `apps/api/src/routes/sync.ts`: upserts and joins
5. `apps/api/src/routes/stats.ts`: the plan's deja vu query in raw SQL

## Behind the scenes

- **Third normal form:** every fact lives in one place. A game's result is in `games`, not copied into every mistake. Tags are their own table, linked by `mistake_tags`, so "how many forks?" is a simple join and GROUP BY.
- **Indexes:** an index is a sorted copy of a column with pointers to rows, like a book's index. `(user_id, due_at)` makes "what's due for this user" fast: Postgres jumps to the user, and the rows are already in due-date order. Unique indexes also enforce rules, like "a game appears once per account".
- **Upserts:** `INSERT ... ON CONFLICT (...) DO UPDATE` inserts a row, or updates it if the unique key already exists. That's what makes syncing the same game twice safe.
- **Transactions:** `db.transaction(async (tx) => ...)` runs everything inside as one unit. If saving the 40th mistake fails, the first 39 are rolled back too.
- **Parameterized SQL:** in `stats.ts`, `${req.user!.id}` inside the `sql` template becomes a `$1` parameter, not text pasted into the query. That's what prevents SQL injection.

## Common mistakes

- Editing an old migration file after it has run somewhere. Always make a new migration instead.
- Forgetting the ownership filter (`WHERE a.user_id = $1`). See note 10.
- Adding a column as `NOT NULL` without a default to a table that already has rows. The migration fails.

## Try this

1. Add a `notes` text column to `mistakes`, run `db:generate`, and read the SQL it makes.
2. In `stats.ts`, change `HAVING COUNT(DISTINCT m.game_id) >= 3` to `>= 2`. Which test fails?
3. Write the SQL for "my mistakes per motif tag". Which tables do you join?
