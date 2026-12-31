# Progress

Where things stand now. A new session starts by reading CLAUDE.md, then this file. Keep it short: when a session's work is live, its section moves to the diary in [archive/progress-2026-12.md](archive/progress-2026-12.md).

## Where we are

**Live at https://movetrace-54w.pages.dev** (web app on Cloudflare Pages, API on Vercel, database on Neon). Everything up to PR 69 is live since Dec 31. The work of these days is described in the [diary](archive/progress-2026-12.md).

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

## Live since Dec 31, 18:00 UTC

**Only rapid games, and drills without repeating** (D-640, D-641, note 135). He asked for both on Dec 31.

- A choice beside every "Analyze" button: all time controls, or only one. The browser remembers it.
- A drill in Deja vu is done after one right round. A miss brings back only that move.
- No new package, no database change.

**Quick answers on a phone** (D-633 to D-637, note 131). On Dec 31 Haseeb wrote that checking a move and the opponent's answer take long on his phone, and that Deja vu lags.

- The cause: up to six engines went on in the background, started by Deja vu or an analysis. They stop now while the player waits or touches the page.
- The next answer is worked out while the player thinks, a clear blunder is refused early, and the result shows before it is saved.
- Only the web app changed. No new package, no database change, no new route.
- Measured on a slowed-down computer, not on his phone.

## Live since Dec 31, 19:00 UTC

**A mark on games with a brilliant move** (D-645, D-646, note 136). He asked for it on Dec 31, and for the total in Insights.

- A "!!" in the Games list says who played it and opens that move. A filter shows only those games. Insights has the total.
- The review no longer calls a move brilliant when the opponent can't legally take the piece.
- Games analyzed before are looked through in the background the first time you open Games or Insights.
- New: version 15 of the browser's database (table `brilliants`, only a cache). No new package, nothing on the server.
- Tried with the demo games and two public players. Not tried with Haseeb's own games or on a real phone.

**Play both sides in the review** (D-650, note 140). He asked on Dec 31 to play the opponent's moves himself instead of always getting the engine's best one. A switch under the board does that, also on the Mistakes page. Only the web app changed. No new package, no database change.

## Next

- Haseeb tries the app on his phone (Android, Redmi Note 10 Pro) when he has time: an analysis with a locked phone, the login with the results of the laptop, a game shared from the Chess.com app, a daily reminder, and the phone on its side. The [report of Dec 30](https://claude.ai/artifact/Bg6WjLrGFh25qrncQQhikN) ends with a list for this. Not known until then: what exactly the Chess.com app shares, and if a real reminder arrives while Chrome is closed.
- The Microsoft Store (phase 5 of the [plan for the app](https://claude.ai/artifact/XfjWHQpxqoenHD8cPHkqTN)) is left out.
