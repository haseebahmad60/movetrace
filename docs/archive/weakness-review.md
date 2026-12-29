# Weak spots in what we built (Dec 24, 2026)

Haseeb asked for a phase that finds and fixes what is weak in the app so far, compared with other chess apps. No new features and no lessons. This page has the comparison, the problems in order of harm, and what comes next.

How we looked: we ran all tests, read the code of the newest parts, and used the running app with 161 to 833 real public games. Every problem marked "seen" was made to happen before it was fixed.

## Comparison

Checked on Dec 24, 2026.

| App                                                                                          | What it does better                                                                                                                                                                                                                                                               | What Movetrace does better                                                                                                           |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Chess.com (closed)                                                                           | [Filters the game list](https://support.chess.com/en/articles/8598090-how-do-i-view-my-own-games) by date, time control, opponent and result. [Game Review](https://support.chess.com/en/articles/8584089-what-is-game-review) has a coach with a voice. Movetrace had no filter. | Reviews have no daily limit. Mistakes come back as puzzles until you solve them.                                                     |
| [Aimchess](https://aimchess.com) (closed, $7.99 a month)                                     | 13 kinds of training. Compares you with players of your rating in six areas.                                                                                                                                                                                                      | Free without a limit. The free Aimchess plan is one report on 40 games a month. Movetrace also finds the same position across games. |
| [Chessigma](https://play.google.com/store/apps/details?id=com.chessigma.app) (closed)        | A phone app. Reads Lichess games and PGN files too.                                                                                                                                                                                                                               | Mistake training is free. There it is in the paid plan.                                                                              |
| [Lichess](https://www.mintlify.com/lichess-org/lila/features/analysis) (open source)         | Perfect endgame answers with up to 7 pieces. Analysis on its own servers.                                                                                                                                                                                                         | Works on Chess.com games. Repeated positions and planned repetition of your own mistakes.                                            |
| [Luft](https://raw.githubusercontent.com/MrGilfy/luft/main/README.md) (open source, desktop) | Reads Lichess and PGN. Drills openings.                                                                                                                                                                                                                                           | Nothing to install, and an account keeps devices in step.                                                                            |
| [Chess Self-Coach](https://pypi.org/project/chess-self-coach/) (open source)                 | Deeper normal scan (18). Checks endgames with up to 7 pieces. You can dismiss a position.                                                                                                                                                                                         | Runs in the browser. Also has Deja vu, clock report and progress.                                                                    |

The core of Movetrace holds up. What the others do better in the parts we have already built is mostly basic use: finding a game, and a page that works on a phone.

## Problems, worst first

| #   | Problem                                                                                                                                                                               | How we know                         | Fixed in |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | -------- |
| 1   | A weakness could be called "worse" only because you played faster games. Rapid first and bullet after gave a false alarm in 27% of our simulated tries, against 0.3% with rapid only. | Simulated from real games           | D-441    |
| 2   | A new version of the site reloaded the page in the middle of a deep scan, and the scan was lost. An import had the same gap.                                                          | Seen (deep scan), read (import)     | D-442    |
| 3   | Changing the order of puzzles while the opponent was answering put the old position on the new puzzle.                                                                                | Seen                                | D-440    |
| 4   | A double click on "Show the answer" counted as two tries in your history and your daily goal.                                                                                         | Seen                                | D-440    |
| 5   | If a try could not be saved, the page stayed on "Checking" for good.                                                                                                                  | Read in the code                    | D-440    |
| 6   | On a phone, the "Review" link of a game was off the screen (it began at pixel 533 of 390).                                                                                            | Seen                                | D-443    |
| 7   | The Games page had no filter. You could not find one opponent, or analyze only your rapid games.                                                                                      | Seen, and Chess.com has it          | D-443    |
| 8   | A deep scan and "Analyze" ran together: 6 engines on 4 cores, so both were slow.                                                                                                      | Seen                                | D-442    |
| 9   | The box "Games to analyze" could not be emptied. Clearing it and typing 25 gave 125.                                                                                                  | Seen                                | D-443    |
| 10  | An account could be removed while one of its games had a deep scan running.                                                                                                           | Read in the code                    | D-442    |
| 11  | A heading in the opening explorer had the wrong level for screen readers.                                                                                                             | Seen (axe, 16 pages in both themes) | -        |

The number in row 1 comes from Lichess games of players above 1800, with the moves of both players mixed. Yours can be higher or lower.

## Known, not fixed

- Accuracy and blunders on the home page mix all time controls. The Progress page splits them.
- Starting a review while many games are analyzed still uses both sets of engines. You are waiting for the review, so we let it start at once.
- Nobody has tested a real Chess.com import of these versions, or "Connect Lichess". Both need Haseeb's own browser.

## What could come next

These are new features, so they wait for Haseeb's yes. The most useful comes first.

1. Check endgames with 7 pieces or fewer against the free Lichess tables, so an endgame verdict is always right. Measured on Dec 24 and not built: it would change a verdict in 1 of 200 games (D-460).
2. Read PGN files and Lichess games.
3. "Don't show this puzzle again".
4. Reset a password by email. Needs a free account at an email service.
