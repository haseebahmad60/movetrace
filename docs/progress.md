# Progress

Where things stand now. A new session starts by reading CLAUDE.md, then this file. Keep it short: when a session's work is live, its section moves to the diary in [archive/progress-2026-12.md](archive/progress-2026-12.md).

## Where we are

**Live at https://movetrace-54w.pages.dev** (web app on Cloudflare Pages, API on Vercel, database on Neon). Everything up to PR 69 is live since Dec 31, 2026. The work of these days is described in the [diary](archive/progress-2026-12.md).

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

## Waiting for Haseeb's go: new puzzles and the offline app (Jan 2)

He wrote on Jan 2 that the phone app is stuck and slow without internet, that puzzles repeat, and that he wants them from his newest games. D-651 to D-656, note 141. How other puzzle apps do it: [puzzle-apps-review.md](archive/puzzle-apps-review.md).

- On a connection without internet every puzzle move failed after 30 seconds. Now all files come from the phone's copy, and a move takes under half a second in our test.
- Only new puzzles, newest games first. Nearly equal ones count as one. The ones you did are in "Repeats", or mixed in again with a setting.
- Less waiting between puzzles, and Lichess puzzles near the player's level work offline.
- Only the web app changed. No new package, no database change, no new route.
- Measured on a computer that imitates a phone, not on his phone.

## Next

- Haseeb tries the app on his phone (Android, Redmi Note 10 Pro) when he has time: an analysis with a locked phone, the login with the results of the laptop, a game shared from the Chess.com app, a daily reminder, and the phone on its side. The [report of Dec 30](https://claude.ai/artifact/Bg6WjLrGFh25qrncQQhikN) ends with a list for this. Not known until then: what exactly the Chess.com app shares, and if a real reminder arrives while Chrome is closed.
- The Microsoft Store (phase 5 of the [plan for the app](https://claude.ai/artifact/XfjWHQpxqoenHD8cPHkqTN)) is left out.
