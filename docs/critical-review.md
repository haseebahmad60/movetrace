# Critical review of Movetrace (Dec 23, 2026)

Haseeb asked for a thorough critical analysis with improvements. This is what I found, what I built, and what I would do next. It replaces the ranking in improvement-report.md (Dec 22).

## In short

The core is good. The mistakes it finds are real: a stronger engine agreed with 153 of 158. The weak part was what the app did with them. Puzzles accepted moves that were not good. "Weak spots" named things the player was not weak at. The home page did not say "train" while any game was waiting for analysis. A returning player with many games waited almost four seconds for the first screen. These are fixed on the branch.

## How I checked

- One real player's 1,390 rapid games, rated about 1750, taken from Lichess and fed in as if they came from Chess.com. 125 were really analyzed. For speed tests I filled in the rest with made-up analysis.
- The full Stockfish 19 at depth 18 judged 158 mistakes, and 437 other moves in their puzzles.
- 14 pages with an accessibility checker (axe), 15 at phone size, and a profiler for speed.
- **Not checked:** a live import from Chess.com and the "Connect Lichess" login. This machine can't reach Chess.com, and both need a real account. One player is also a small sample. Another level may show other problems.

## Proven problems, now fixed

Ranked by how much they matter to the player.

| #   | Problem                                              | Before                                                                                             | After                                                                                    |
| --- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1   | Puzzles said "correct" to weak moves                 | Of 307 accepted moves, 27 lost 20+ points of win chance and 68 lost 10 to 20. 9 good ones refused. | Of 241 accepted, 1 loses 20+ and 25 lose 10 to 20. No good one refused. (D-190)          |
| 2   | Weak spots misled                                    | First on the list: the middlegame, 2.4 serious errors per 100 moves. The opponents made 2.7 there. | A phase is listed only when you do clearly worse than your opponents. (D-191)            |
| 3   | The home page did not say train                      | "Step 2 of 3: analyze", with 120 puzzles waiting                                                   | "Start training" first, analysis second (D-192)                                          |
| 4   | Slow with many mistakes (2,622)                      | Overview 3.7 s, Puzzles 8.2 s, Clock report 3.2 s                                                  | 1.1 s, 2.0 s, 0.3 s (D-193)                                                              |
| 5   | A tab opened before an update broke on the next page | Error page, reproduced                                                                             | Reloads itself once (D-195). Likely the cause of the two failures on Dec 23, not proven. |
| 6   | The browser could delete all data                    | Never asked to keep it                                                                             | Asked after an import, and Settings shows the answer (D-194)                             |
| 7   | A new password left old logins open                  | Every other browser stayed signed in                                                               | They are signed out (D-197)                                                              |
| 8   | Import confused blitz players                        | Only rapid ticked. "No new games" gave the wrong reason.                                           | Blitz and rapid ticked, and the message names what was left out (D-196)                  |
| 9   | Games without moves failed forever                   | 3 of about 128 games, so never "All caught up"                                                     | Skipped at import, and old ones can be analyzed (D-196)                                  |
| 10  | Gold text was too pale                               | 3.6 to 1 contrast, on every page                                                                   | At least 4.5 to 1. The checker finds nothing on 14 pages in the light theme.             |

## What holds up

- The mistake labels: 153 of 158 lose at least 20 points at depth 18, 4 lose 10 to 20, 1 loses less than 10.
- The suggested best move: only 1 of 158 was 10 points worse than the deep engine's choice.
- Importing 1,390 games takes under 2 seconds once Chess.com has answered.
- No sideways scrolling on a phone on any of 15 pages.
- Passwords, sessions and protection against forged requests are done well.

## Does it make you better?

It trains the right thing: your own costliest mistakes, on a schedule. I can't prove that it raises a rating. No test here could. That needs weeks of real use.

Two gaps are my opinion:

- **Nothing brings you back.** The app knows what you should review today, but tells you only if you open it.
- **It asks the same question in three places.** Weak spots, Tutor and Insights all answer "what am I bad at?". A player should get one answer.

## Compared with others

| App                                                                                        | Better than Movetrace                                                                      | Worse than Movetrace                                                             |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| [Lichess](https://lichess.org/blog/WFvLpiQAACMA8e9D/learn-from-your-mistakes)              | Free, huge puzzle set, analysis on a server. "Learn from your mistakes" works on any game. | Works one game at a time. It does not bring your mistake back next week.         |
| [Chess.com Game Review](https://support.chess.com/en/articles/8584089-what-is-game-review) | Where the games already are. A friendlier coach. Retry for key mistakes.                   | Free use is limited per day. The rest needs a paid plan.                         |
| [Aimchess](https://aimchess.com)                                                           | More kinds of training: defending, time use, blunder checks. Compares you with your level. | Free: one report of 40 games a month and one session a day. Paid: $7.99 a month. |

Movetrace is the only one of these where your own mistakes come back on a schedule, for free and without a limit, together with the positions you keep reaching. That is the thing to protect. The weak side is trust and polish, so this round went there. The "worse" column is my reading of their public pages. I did not use the paid versions.

## What to do next

Ranked by value against effort. Ideas 1, 3 and 4 are done since Dec 23 (D-250 to D-252).

| #   | Idea                                                                                             | Value  | Effort | Kind                                                             |
| --- | ------------------------------------------------------------------------------------------------ | ------ | ------ | ---------------------------------------------------------------- |
| 1   | Compare tactics with opponents too. "You leave pieces hanging" counted 17, the opponents had 41. | High   | Medium | Proven problem. The page now says that tactics are not compared. |
| 2   | Extra puzzles for a weak spot from the free Lichess set                                          | High   | Medium | Opinion. Offered before, not answered.                           |
| 3   | One answer to "what should I work on": merge weak spots into the Tutor                           | High   | Medium | Opinion                                                          |
| 4   | "Your week" on the home page: played, trained, fixed                                             | Medium | Small  | Opinion                                                          |
| 5   | Password reset                                                                                   | Medium | Medium | Proven gap. Needs an email service with a free plan.             |
| 6   | Don't show "You made a mistake here" before the first try                                        | Small  | Small  | Done (D-243).                                                    |
| 7   | Rate limits shared by all servers, and a clean-up of old sessions on Vercel                      | Small  | Small  | Proven, harmless at this size                                    |

## What I would drop or fold away

All opinions. Nothing was removed.

- The number on the Puzzles tab when it is in the thousands. It reads like debt. Show today's goal.
- The Practice tab in Progress. It overlaps with the level chip and the goal.
- The clock report as its own page. It fits inside Insights.
