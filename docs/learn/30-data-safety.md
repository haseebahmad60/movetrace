# 30. Keeping user data right: archived mistakes, strict backups, fresh caches, CSRF

Four fixes where the app could show or keep the wrong data. Decisions D-060 to D-063.

## What it does

- When you analyze a game again and some old mistakes are gone, the server archives them. Their history stays, but they stop being puzzles.
- A backup file is checked row by row before anything is written.
- The deja vu page rebuilds itself whenever games or mistakes change.
- The API refuses state-changing requests that may come from another site.

## How it works, step by step

**Archiving (D-060)**

1. The browser's sync sends each game with `mistakesComplete: true` when it has a full analysis (`apps/web/src/account/sync.ts`).
2. `apps/api/src/routes/sync.ts` upserts the mistakes it got and sets `archived_at = now()` on every other active mistake of that game.
3. `/sync/state` and the stats SQL skip rows where `archived_at` is set.
4. A puzzle attempt for an archived mistake comes back in `rejectedIds`. The client drops it from the queue instead of retrying forever.

Migration `0005_archive_mistakes_attempt_moves.sql` adds two nullable columns. Nullable columns need no default and no rewrite of old rows, so the migration is safe on a live database.

**Backups (D-062)**

1. `parseBackup` in `apps/web/src/settings/backup.ts` reads the file, migrates version 1 to 2, then calls `checkBackupTables` in `backup-schema.ts`.
2. Every table has a checker: field types, ranges, ids that agree (a mistake id must be `gameId:ply`), evals with exactly one of `cp` or `mate`, known setting keys.
3. Duplicate keys and analyses for unknown games are refused. Duplicate attempts are counted and imported once.
4. `applyImport` writes everything in one transaction and deletes cached keys and reviews of games whose PGN changed.

**Deja vu cache (D-061)**

`Dexie.on('storagemutated')` fires on every write in any tab. `dejavu.ts` raises a generation number when the write touched games or mistakes. The cached result is keyed by that number.

**CSRF (D-063)**

`originVerdict(origin, fetchSite, config)` in `apps/api/src/app.ts`: cross-site means no; an Origin must be on the allow list; no Origin is allowed only with `Sec-Fetch-Site: same-origin`.

## Common mistakes

- Deleting rows to "clean up" when other rows point at them. Soft delete keeps history.
- Trusting a backup because it parsed as JSON. Parsing only checks the syntax.
- Caching by "number of games". Two different sets of games can have the same count.
- Letting a missing Origin through "to be safe". Safe for whom? It fails open.

## Files to read, in order

1. `apps/api/drizzle/0005_archive_mistakes_attempt_moves.sql`, `apps/api/src/db/schema.ts`
2. `apps/api/src/routes/sync.ts`, then `apps/api/test/sync.test.ts` ("reanalysis reconciles mistakes")
3. `apps/web/src/settings/backup-schema.ts`, `apps/web/src/settings/backup.ts`, `apps/web/test/backup.test.ts`
4. `apps/web/src/dejavu/dejavu.ts`, `apps/web/test/dejavu.test.ts`
5. `apps/api/src/app.ts` (`originVerdict`), `apps/api/test/csrf.test.ts`

## Try this

- Write the SQL that counts archived mistakes per user. Which index would make it fast?
- Edit an exported backup by hand so a mistake id says `chesscom:1:30` but its game is `chesscom:2`. What does the import say?
- Send a POST with `curl` and no Origin header to a local API. What status comes back?
