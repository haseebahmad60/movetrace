# Improvement report (Dec 22, 2026)

> A newer review is in [critical-review.md](critical-review.md) (Dec 23).

An analysis of Movetrace as it is on the branch `claude/live-test-fixes`, a study of the source code of six open-source chess and memory projects, and a ranked list of what to improve. Items 1 to 5 were built the same day; see the end.

## Main findings

1. **Spaced repetition does not work for a player with a backlog.** The daily queue draws never-seen puzzles and due reviews from one pool, weighted only by how bad the mistake was. With 541 mistakes, a simulation of 15 due reviews shows 0.4 of them in the next 15 puzzles. The rest stay in the pile.
2. **A puzzle never says why.** A wrong move gets "Not that move". A failed puzzle shows an arrow. The app already has a good explanation with a replay on the Mistakes page, but the Puzzles page doesn't show it or link to it.
3. **Four solves in four minutes retire a puzzle.** Practicing a weak spot includes puzzles that are not due, and each solve moves them a step closer to retirement.
4. **The original mistake can be marked correct.** Games are analyzed at depth 14 and answers are checked at depth 12. In a test on 88 real mistakes, 3 of the game moves passed as correct answers.
5. **"Most of your errors happen in the middlegame" partly counts how long the middlegame is.** Weak spots compare counts, not rates.

Import, sync, backup, tactic proof, the trend statistics and the accuracy formula held up. I found nothing in them worth changing now.

## How this was checked

- Baseline: 534 unit tests (347 core, 122 web, 65 API) and 8 browser tests, all passing before any change.
- Every page opened with the four sample games at 1366x768 and 390x844.
- Mistake measurements used public positions in the Chess Self-Coach repository (one club player's 397 games). They were used on the test machine only and are not in this repository.
- A live import from Chess.com was **not** tested. The test machine can't reach `api.chess.com`. The browser tests answer that API from a saved month of real games.

## Feature by feature

"Confirmed" means seen in the code and reproduced. "Opinion" means a judgment.

| Feature              | Works well                                                                        | Weak                                                                                                   | Status                              |
| -------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------- |
| Import and analysis  | Newest games first, honest time estimate, crash recovery. 4 games took 13 s here. | Nothing found                                                                                          |                                     |
| Game review          | Labels, graph, key moments, explanation per move                                  | This was wrong: see D-090 to D-095                                                                     |                                     |
| Mistakes and tactics | Labels need proof from the engine line                                            | 294 of 541 test mistakes (54%) get no tactic name                                                      | Confirmed, mostly by design (D-065) |
| Puzzles              | Any move that keeps the result is accepted, hint, one retry                       | No reason given for a wrong move; game move can pass; some puzzles accept almost anything (see item 6) | Confirmed                           |
| Spaced repetition    | Simple schedule, correct maths                                                    | Reviews drown in new puzzles; early practice counts as a review                                        | Confirmed                           |
| Weak spots           | Sample sizes and a practice button                                                | Phases compared by count                                                                               | Confirmed                           |
| Deja vu              | Filters, record, repeated wrong move                                              | Needs a few dozen games before it shows anything                                                       | Opinion: fine, the page says so     |
| Openings             | Explorer, first error, performance                                                | A performance rating from a single game looks more certain than it is                                  | Opinion                             |
| Progress, clock, XP  | Honest comparisons, real denominators                                             | "By phase" on the clock page has counts only                                                           | Confirmed (`ClockPage.tsx`)         |
| Sync and backup      | Strict checks, no silent overwrites                                               | Nothing found                                                                                          |                                     |
| First visit, phone   | Sample games, one next step                                                       | Opening names are centered and the note under the Games table is cut off on a phone                    | Confirmed, small                    |

## What the open-source projects do

Commits are the ones read on Dec 22, 2026. Only ideas were used. No code or assets were copied.

| Project                                                             | License, last commit               | Worth learning                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Lichess (lila)](https://github.com/lichess-org/lila)               | AGPL-3, Dec 22, 2026               | [`retroCtrl.ts`](https://github.com/lichess-org/lila/blob/master/ui/analyse/src/retrospect/retroCtrl.ts): the move played in the game always fails, and the fault is named before you try. Insights divides by moves, and has "move time" and "piece moved" as dimensions. The Tutor module measures saved games as well as converted ones. |
| [lichess-puzzler](https://github.com/ornicar/lichess-puzzler)       | AGPL-3, Oct 23, 2026               | [`generator.py`](https://github.com/ornicar/lichess-puzzler/blob/master/generator/generator.py): a puzzle needs one clearly best move, well ahead of the second best.                                                                                                                                                                       |
| [En Croissant](https://github.com/franciscoBSalgueiro/en-croissant) | GPL-3, Dec 20, 2026                | [`opening.ts`](https://github.com/franciscoBSalgueiro/en-croissant/blob/master/src/components/files/opening.ts): cards are "unseen", "due" or "practiced", counted separately. Only due cards are asked.                                                                                                                                    |
| [Chess Self-Coach](https://github.com/bobain/chess-self-coach)      | MIT, Apr 16, 2026                  | `selectPositions` in [`pwa/app.js`](https://github.com/bobain/chess-self-coach/blob/main/pwa/app.js): overdue first, then new. The explanation shows with the answer.                                                                                                                                                                       |
| [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs)        | MIT, Dec 20, 2026                  | The time since the last review is an input to the schedule, so a repeat after five minutes is not worth a repeat after a week.                                                                                                                                                                                                              |
| [Chessdriller](https://github.com/gtim/chessdriller)                | No license file found, Nov 2, 2025 | Opening lines are asked from the start of the line, so you learn how you got there. Opening repertoires are a new feature, so not used.                                                                                                                                                                                                     |

Chessli2 was dropped: last commit June 2024, and it builds Anki decks rather than training in the app.

## Ranked recommendations

Ranked by learning value for the effort.

| #   | Improvement                                                                            | Problem it solves                                                                    | Evidence                                                                                 | Inspiration                    | Value     | Effort                                                               | Risk                                   |
| --- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ------------------------------ | --------- | -------------------------------------------------------------------- | -------------------------------------- |
| 1   | Due reviews come before new puzzles, with some new ones mixed in, and both are counted | Puzzles you failed don't come back when they should                                  | 0.4 of 15 due reviews shown in the next 15 puzzles with 541 mistakes (`loadPuzzleQueue`) | En Croissant, Self-Coach       | Very high | Small                                                                | Low                                    |
| 2   | Say what is wrong with a wrong move, and explain the puzzle once it ends               | You learn the answer but not the reason                                              | `PuzzlesPage.tsx`: "Not that move", no explanation                                       | Lichess retrospect, Self-Coach | Very high | Medium                                                               | Low                                    |
| 3   | Practice before a puzzle is due doesn't move it toward retirement                      | Repeating a set on one evening retires it                                            | 4 solves in 4 minutes give `retired: true` (`review`)                                    | FSRS, En Croissant             | High      | Small                                                                | Low                                    |
| 4   | Never accept the move you played in the game                                           | The mistake itself can be marked "Correct"                                           | 3 of 88 at depth 12                                                                      | Lichess retrospect             | High      | Small                                                                | Low                                    |
| 5   | Compare phases by errors per 100 moves                                                 | The longest phase looks like the weakest                                             | Test player: 2.3 per 100 moves in the opening, 8.0 in the middlegame, 6.4 in the endgame | Lichess Insights               | Medium    | Small                                                                | Low                                    |
| 6   | Mark puzzles where nearly any safe move works                                          | A solve proves little when most moves pass                                           | In 16 of 88 at least half of all legal moves were accepted                               | lichess-puzzler                | Medium    | Medium: one extra search per mistake, new field to store and back up | Medium                                 |
| 7   | Errors by time spent on the move                                                       | Shows whether you go wrong by moving too fast. The clock report only knows time left | Clock times are already read per move (`readClocks`)                                     | Lichess Insights, "move time"  | Medium    | Medium                                                               | Low                                    |
| 8   | "Saved" next to "Converted": lost positions you drew or won                            | Only winning positions are measured                                                  | `conversion.ts` is one-sided                                                             | Lichess Tutor, resourcefulness | Medium    | Small                                                                | Low                                    |
| 9   | Send engine lines with the synced mistakes                                             | On a new device each explanation waits for Stockfish                                 | Known gap in progress.md                                                                 | Own finding                    | Medium    | Medium: server migration                                             | Medium                                 |
| 10  | Name more positional errors                                                            | 54% of mistakes have no name to train by                                             | 294 of 541                                                                               | lichess-puzzler tagger         | Medium    | Large                                                                | High: wrong labels are worse than none |

## Considered and rejected

- **Replace the schedule with FSRS.** Its advantage comes from fitting many reviews per card. Here a puzzle retires after 4 solves, and a new state shape would need changes in the server, sync and backups. Items 1 and 3 fix the real problem.
- **Merge puzzles with the same position.** Only 1 position in 541 mistakes came up twice. Not worth the code.
- **Accept only one solution, as Lichess does.** The MVP says every move that keeps the result is correct, and D-055 already looked at this.
- **Opening repertoire trainer.** Useful, but a new feature, and this work is about the existing ones.
- **Masters opening database.** Needs an outside service for every position (rejected in D-056).
- **AI-written explanations.** Can't be checked against the position (rejected in D-040).
- **Comparing you with players of your rating.** Lichess has millions of games for that. We have one player per browser.

## Built on Dec 22

| #   | Before                                                      | After                                                     | Decision |
| --- | ----------------------------------------------------------- | --------------------------------------------------------- | -------- |
| 1   | 0.4 of 15 due reviews in the next 15 puzzles (541 mistakes) | 12 of the next 15 puzzles are reviews                     | D-081    |
| 2   | "Not that move" and an arrow                                | The reply, what it wins, then both lines to click through | D-084    |
| 3   | 4 solves in 4 minutes retire a puzzle                       | They count as one                                         | D-082    |
| 4   | 3 of 88 game moves accepted                                 | Always refused                                            | D-083    |
| 5   | Phase with the most errors                                  | Phase with the highest rate, if one stands out            | D-085    |

The two small phone problems from the table above are fixed too. Items 6 to 10 are not started. Item 6 comes next: it needs a second engine line for each mistake, saved in the browser and in backups.
