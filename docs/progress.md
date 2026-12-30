# Progress

Where things stand now. A new session starts by reading CLAUDE.md, then this file. Keep it short: when a session's work is live, its section moves to the diary in [archive/progress-2026-12.md](archive/progress-2026-12.md).

## Where we are

**Live at https://movetrace-54w.pages.dev** (web app on Cloudflare Pages, API on Vercel, database on Neon). Everything up to PR 59 is live since Dec 29. The work of that day is described in the [diary](archive/progress-2026-12.md).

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
- Split the next two big files: `sync.ts` (994 lines) and `DejaVuPage.tsx` (704).
- Remove `/api/sync/state`, which is only for pages opened before Dec 23.

Measured and not worth building: endgame tables (D-460), and three ideas for a faster analysis (decisions.md, "Measured on Dec 25 and not built").

## Known limitations

- Analysis uses the lite Stockfish network and misses about 1 real mistake in 5 ([accuracy-check.md](accuracy-check.md)).
- Games and engine analysis stay in the browser. A new device needs an import, or a backup file.
- A tactic is named only when the engine's line proves it, so some mistakes have no label.
- Puzzle difficulty is an estimate. It is not measured on many players.
- After a device takes over a newer analysis from another one, its Insights still use its own engine scores (D-273).
- Sign-up says when an email already has an account.

## Waiting for Haseeb's go

- **Movetrace as an app** (D-600 to D-602, note 120). It can be installed on Windows, Mac, Linux, Android and iPhone. More has "Install the app", Settings has the button or the steps for the browser, and an app that stays open offers a new version. Checked: a real install in Chrome that opened offline in its own window, unit tests, `install.spec.ts`. Not tried on a real phone.

## Checked on Dec 30, before that work

All unit and browser tests pass, 49 browser tests pass on the live site, and Sentry and Vercel show no errors. On the live site, 37 real games of a Chess.com player were imported and 10 analyzed, and their puzzles opened.
