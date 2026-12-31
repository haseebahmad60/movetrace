# Progress

Where things stand now. A new session starts by reading CLAUDE.md, then this file. Keep it short: when a session's work is live, its section moves to the diary in [archive/progress-2026-12.md](archive/progress-2026-12.md).

## Where we are

**Live at https://movetrace-54w.pages.dev** (web app on Cloudflare Pages, API on Vercel, database on Neon). Everything up to PR 64 is live since Dec 30. The work of these days is described in the [diary](archive/progress-2026-12.md).

- The MVP and its gates A to D passed on Dec 16. Plan v2 (longer puzzles, XP) and plan v3 (Deja vu for all games, Win it back, faster analysis) are done.
- On Dec 29 Haseeb shared an outside review with 11 ranked points. What Claude can do is done and live. The rest needs Haseeb, see below.
- A new reader starts with [final-summary.md](final-summary.md) and [top-decisions.md](top-decisions.md).

## The outside review of Dec 27

| #    | Point                                                     | State                                                                             |
| ---- | --------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 1    | Haseeb owns a part of the code and writes a one-page note | Haseeb's own work                                                                 |
| 2    | Puzzles with one clear answer                             | Done, D-550                                                                       |
| 3, 4 | Deja vu in the demo, a shorter menu                       | Done, D-570 to D-576. Live since Dec 29 (PR 55)                                   |
| 5, 9 | One set of engine numbers, explanations that name pieces  | Done, D-551 and D-552                                                             |
| 6    | A reason to come back                                     | Done, a daily reminder on the device (D-615). Email needs a service               |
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
- Read Lichess games and PGN files. CLAUDE.md leaves Lichess out for now.
- "Don't show this puzzle again".
- Split the next two big files: `sync.ts` (1,057 lines) and `DejaVuPage.tsx` (718).
- Remove `/api/sync/state`, which is only for pages opened before Dec 23.

Measured and not worth building: endgame tables (D-460), and three ideas for a faster analysis (decisions.md, "Measured on Dec 25 and not built").

## Known limitations

- Analysis uses the lite Stockfish network and misses about 1 real mistake in 5 ([accuracy-check.md](accuracy-check.md)).
- The moves of the games and the deep scans stay in the browser. A new device needs one press to import the games (D-630), or a backup file.
- Puzzles solved on two devices without a connection: the puzzle rating counts those of one device only (D-629).
- A tactic is named only when the engine's line proves it, so some mistakes have no label.
- Puzzle difficulty is an estimate. It is not measured on many players.
- Sign-up says when an email already has an account.

## Waiting for Haseeb's go

**Only rapid games, and drills without repeating** (D-640, D-641, note 135). He asked for both on Dec 31.

- A choice beside every "Analyze" button: all time controls, or only one. The browser remembers it.
- A drill in Deja vu is done after one right round. A miss brings back only that move.
- No new package, no database change.

**The site and the app, improved** (PR 65, D-620 to D-632, notes 126 to 130). On Dec 30 Haseeb asked for no more features, but for a thorough look and useful improvements. What we found, with numbers and in order, is in [archive/site-and-app-review.md](archive/site-and-app-review.md). In short:

- Deja vu, "This week", the training sessions and Openings show the last answer at once and the new one some seconds later. The app starts from its own copy, also on a bad connection.
- The first look through newly imported games takes 5 seconds instead of 33, for 4,887 games on our test computer.
- The daily review ends at the daily goal. N or Enter opens the next puzzle with one press.
- On a phone: the whole board when you turn it, games on the first screen of the Games page, the reason before the tools, and Back closes what is open.
- Explanations name a checkmate that a move threatens or stops.
- With an account, a second device has everything but the moves of the games: also drills, games won back, Lichess puzzles, both puzzle ratings, the daily goal, and the engine's answers for the positions you repeat. "Log in" is on its first page, and one press gets the games.
- New: version 14 of the browser's database (table `answers`, only a cache). On the server two tables (`training_results` and `repeated_positions`, migrations 0014 and 0015, which only add) and three routes (`POST /api/sync/results`, `POST` and `GET /api/sync/repeats`). No new package.
- Checked: 670 tests in core, 546 in the web app, 213 in the API, 80 browser tests, and 15 pages in 12 window sizes.
- After the merge the first start still gets its page from the site, because the old service worker answers it. From the second start on the app uses its own copy, and later versions are offered with "Update ready".

## Next

- Haseeb tries the app on his phone (Android, Redmi Note 10 Pro) when he has time: an analysis with a locked phone, the login with the results of the laptop, a game shared from the Chess.com app, a daily reminder, and the phone on its side. Not known until then: what exactly the Chess.com app shares, and if a real reminder arrives while Chrome is closed.
- The Microsoft Store (phase 5 of the [plan for the app](https://claude.ai/artifact/XfjWHQpxqoenHD8cPHkqTN)) is left out.
