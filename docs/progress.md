# Progress

Where things stand now. A new session starts by reading CLAUDE.md, then this file. Keep it short: when a session's work is live, its section moves to the diary in [archive/progress-2026-12.md](archive/progress-2026-12.md).

## Where we are

**Live at https://movetrace-54w.pages.dev** (web app on Cloudflare Pages, API on Vercel, database on Neon). Everything up to PR 56 is live since Dec 29.

- The MVP and its gates A to D passed on Dec 16. Plan v2 (longer puzzles, XP) and plan v3 (Deja vu for all games, Win it back, faster analysis) are done.
- On Dec 29 Haseeb shared an outside review with 11 ranked points. Each is being worked on, see below.
- A new reader starts with [final-summary.md](final-summary.md) and [top-decisions.md](top-decisions.md).

## The outside review of Dec 27

| #    | Point                                                     | State                                                                             |
| ---- | --------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 1    | Haseeb owns a part of the code and writes a one-page note | Haseeb's own work                                                                 |
| 2    | Puzzles with one clear answer                             | Done, D-550                                                                       |
| 3, 4 | Deja vu in the demo, a shorter menu                       | Done, D-570 to D-576. Live since Dec 29 (PR 55)                                   |
| 5, 9 | One set of engine numbers, explanations that name pieces  | Done, D-551 and D-552                                                             |
| 6    | A reason to come back                                     | Needs an email service. Only Haseeb can make the free account                     |
| 7    | Split the biggest components                              | Done, D-553 and D-554                                                             |
| 8    | Migrations when you deploy                                | Done, D-590                                                                       |
| 10   | An address people can remember                            | Haseeb's step: a free name from is-a.dev, asked for with a pull request on GitHub |
| 11   | Fewer docs, kept current                                  | Done, D-591. Also the sync pictures (note 118) and a shorter README               |

Checked against the code: the decision log has 237 entries, not 534, because the numbers skip. The other claims about docs and migrations were right.

## Only Haseeb can do these

1. Sign in with Google once on the live site. The rest of the login was checked after PR 53, this was not.
2. On GitHub: turn on Dependabot alerts and add a rule for `main`.
3. One real Chess.com import and one "Connect Lichess" login.
4. A look at Deja vu, the Games page and "Win it back" with your own games.
5. The address of a Buy me a coffee page, if there is one (`apps/web/src/ui/links.ts`).
6. Put links to the site where chess players are.

## Ideas, none started

- Password reset by email (needs the same email service as point 6).
- Sync the puzzle rating, drill results and won-back games to the account.
- Read Lichess games and PGN files. CLAUDE.md leaves Lichess out for now.
- "Don't show this puzzle again".
- Remove `/api/sync/state`, which is only for pages opened before Dec 23.

Measured and not worth building: endgame tables (D-460), and three ideas for a faster analysis (decisions.md, "Measured on Dec 25 and not built").

## Known limitations

- Analysis uses the lite Stockfish network and misses about 1 real mistake in 5 ([accuracy-check.md](accuracy-check.md)).
- Games and engine analysis stay in the browser. A new device needs an import, or a backup file.
- A tactic is named only when the engine's line proves it, so some mistakes have no label.
- Puzzle difficulty is an estimate. It is not measured on many players.
- After a device takes over a newer analysis from another one, its Insights still use its own engine scores (D-273).
- Sign-up says when an email already has an account.

## Bots and AI attack tools (Dec 29)

Haseeb asked for protection against AI attack tools like ARTEX, bots and other likely attacks.

- The API only answers our own site, and Cloudflare forwards only real paths (D-540).
- A pause for probing, limits for the whole site, and one report to Sentry when they are reached (D-541).
- Leaked passwords are refused (D-542). Deleting an account needs the password or a new Google login (D-543). The Google login has PKCE and a nonce (D-544).
- New packages wait three days, and a weekly job checks for known holes (D-545). CLAUDE.md has three new safety rules.
- Learn note 107. No change to the databases.
- Checked: 622 tests in core, 425 in the web app, 136 in the API, 60 browser tests. Also through Cloudflare's own local server, with the secret on.
- Live since Dec 29 with Haseeb's go (PR 53). Checked on the live site: sign up, log in, sync, settings, deleting an account, a leaked password, the start of the Google login, and 403 for direct calls to the API.
- `DATABASE_URL` and `PROXY_SECRET` are now set for production only at Vercel. A preview of a branch builds, but its API can't start.
- Open: a whole Google login by Haseeb.
- Open, only Haseeb can do it: Dependabot alerts and a rule for `main` on GitHub.

## Migrations at deploy, fewer docs (Dec 29)

Points 8 and 11 of the outside review. Branch `claude/project-thread-0bt48n`.

- The database is changed by the build on Vercel, not by the API when it starts (D-590). A preview skips the step. A failed migration stops the deploy, and the live version stays.
- Tried on a real Postgres: all 12 migrations, a second run that finds nothing to do, and a sign-up on the built API.
- Plans, reviews and the diary moved to `docs/archive/` (D-591). New: [top-decisions.md](top-decisions.md).
- Sync as two pictures, with what happens when devices disagree (note 118). Sync itself is unchanged.
- README: what is technically interesting comes near the top, decision numbers are gone, and it says who built it.
- Learn notes 117 and 118. No new migration.
- After it goes live: look in Vercel's build log for "Migrations applied", and check `/api/auth/me` through the site.

## Clear puzzles, one set of numbers (Dec 29)

Points 2, 5 and 9 of the outside review. Branch `claude/project-thread-htxppu`.

- A mistake where four or more moves were good is no puzzle any more. It stays in the lists and the stats (D-550). The Deja vu session keeps the ones you repeat. In 115 real mistakes that was 4 in 10.
- The review uses the saved analysis, so a move has the same numbers on every page. The review of an analyzed game opens in about a second (D-551).
- Explanations name pieces and squares: "Fork: Bxe7 attacks your rooks on d8 and f8 at once." (D-552)
- Learn notes 108 to 110. No new version of the browser's database, no change to the API.
- Checked: 631 tests in core, 438 in the web app, 142 in the API, 62 browser tests. A real browser with the sample games: 7 serious mistakes gave 4 puzzles, and the review and the Mistakes page show the same numbers.
- After it goes live: players see fewer puzzles waiting. Old mistakes are checked in the background, newest first.
- Live since Dec 29 with Haseeb's go (PR 56). 50 of 51 browser tests passed on the live site. The last one looked for the font too early, and now it waits.

## Smaller pages, folders by feature (Dec 29)

Point 7 of the outside review. Branch `claude/project-thread-htxppu`, waits for Haseeb's go.

- The Puzzles page went from 901 lines and 26 states to 366 lines and one reducer (D-553). The review page went from 931 to about 240, with the rest in files of its own.
- `apps/web/src` has a folder for each feature (D-554). The paths in the notes are updated, except in `docs/archive`.
- Nothing changes for the player. Learn note 111.
- Checked: 631 tests in core, 451 in the web app, 62 browser tests.
- Not split yet: `sync.ts` (994 lines) and `DejaVuPage.tsx` (704).

- Live since Dec 29 (PR 54). The build log said "Migrations applied", and the API answers through the site.

## A demo with Deja vu, and a shorter menu (Dec 29)

Points 3 and 4 of the outside review, and its small layout remarks. Live since Dec 29 with Haseeb's go (PR 55), checked there with 48 browser tests.

- "Try it with sample games" loads 150 analyzed games of one anonymous player in about 4 seconds and opens Deja vu. The first entry went wrong in 14 of 14 games (D-570).
- The demo never goes to the server, also not when the visitor signs up (D-571).
- The menu has Home, Puzzles, Deja vu, Games and More (D-572). Every page and address is still there.
- Puzzles: three training sessions in sight (D-573), and the panel says which game the position is from (D-574).
- Review: whole names. Boards: dark rank numbers and file letters.
- One headline everywhere, and the first page says where games are kept (D-575).
- Found on the way: the Deja vu session on Puzzles missed mistakes before move 6. Now it has what the Deja vu page lists (D-576).
- Learn notes 113 and 114. No change to the API or to any database.
- Not done: the app reviews a demo game with the engine when you open it, as with any game. The session about points 5 and 9 works on that.
