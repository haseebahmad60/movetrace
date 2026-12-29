# How accurate is the analysis? (Dec 23, 2026)

An outside review asked for this: the earlier check used one player, rated about 1750. This one covers beginners, club players and advanced players, and three time controls. Decisions D-240 to D-244. Learn note 56 explains the method.

## In short

- **When Movetrace says "mistake", it is one in 96 of 100 cases,** at every level. Most of the rest are close calls.
- **It misses about 1 real mistake in 5.** All of the missed ones we found were close to the limit, so the app called them inaccuracies. None of 270 "fine" moves was a mistake.
- **The suggested best move was never bad,** in 345 cases.
- **Puzzles accepted no bad answer,** in 222 accepted moves.
- **Deja vu was less reliable than it looked.** That is fixed.

## The numbers

162 random rated Lichess games, 54 per level. The judge is the full Stockfish 19 with about 4 times the work per move, and more where it disagreed with the app.

|                     | Mistakes judged | Real  | Mistakes found | Missed wins confirmed |
| ------------------- | --------------- | ----- | -------------- | --------------------- |
| Beginner, 800-1200  | 120             | 95.0% | 87%            | 32 of 35              |
| Club, 1200-1800     | 120             | 97.5% | 83%            | 28 of 29              |
| Advanced, 1800-2400 | 105             | 94.3% | 73%            | 35 of 41              |
| Bullet              | 120             | 94.2% | 86%            | 33 of 37              |
| Blitz               | 105             | 94.3% | 72%            | 25 of 29              |
| Rapid               | 120             | 98.3% | 85%            | 37 of 39              |
| **All**             | **345**         | 95.7% | 82%            | 95 of 105             |

- **Real** (precision): the move loses 20 points of win chance or more according to the judge.
- **Found** (recall): of all real mistakes, how many the app flags. This one is an estimate. It rests on 405 judged moves that the app did not flag, scaled up, so the differences between the rows are not certain.
- 11 of the 15 wrong ones lose 10 to 20 points. They are inaccuracies, not good moves. 4 lose less than 10.

**Why not lower the limit to find more?** The missed ones lose 11 to 20 points for the app and 21 to 39 for the judge. A lower limit would find them, and with each of them almost five moves that are only inaccuracies. For training, a wrong "mistake" is worse than a missing one.

## Puzzle answers

For 135 puzzles we took up to four tempting moves that are not the solution. 531 moves in all.

| The app says               | Moves | The judge says                                      |
| -------------------------- | ----- | --------------------------------------------------- |
| Right                      | 222   | 195 lose under 10 points, 27 lose 10 to 20, 0 more  |
| Playable, or wrong         | 309   | 26 lose under 10 points                             |
| ...of which counted a miss | 240   | 12 lose under 10 points. With the new rule, about 5 |

The new rule (D-244): a move that loses under 15 points is never a miss. It goes back with "there is a better move", without costing a try.

## Deja vu

9 real players from about 930 to 2340, 400 analyzed games each.

| Question                                                                    | Answer                                                                   |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Same move goes wrong on two boards. Does the same punishment work for both? | Up to 4 squares apart: 54%. 5 or 6: about 31%. 7 or 8: about 21%.        |
| You played another move nearby. Was your usual move really wrong there?     | In 44% of 726 positions. In the others, "played it right" meant nothing. |
| Is the usual move fine where the page says so?                              | Yes, in 95%.                                                             |
| How long does it take?                                                      | 0.3 seconds for 1,800 games, 1 second for 3,600.                         |

What changed (D-241, D-242): boards more than 4 squares apart need the same answer from the engine. "Played it right" counts only where the engine says that the usual move would have been wrong. Moves are compared by their squares, not by notation. For these players, 38 mistakes were called fixed before and 28 now.

## Sacrifices and repeated positions

- 300 Lichess puzzles that start with a sacrifice: the app's engine plays the same move in 295, and none of the 300 is called a mistake or an inaccuracy (D-275).
- 39 public games that ended by repetition: in 7 the engine called the drawn final position clearly winning, even when it knew the earlier moves. The app scores it as a draw now (D-274).

## Would a deeper scan be better? (Dec 24)

The same engine at several depths, on 216 of the judged moves, with two lines per position like the game review.

| Scan                 | Flagged moves that are real | Real mistakes found | Work per position |
| -------------------- | --------------------------- | ------------------- | ----------------- |
| Normal (depth 14)    | 95.6%                       | 81%                 | 0.2 million nodes |
| Depth 16             | 95.8%                       | 88%                 | 0.4 million       |
| Depth 18 (deep scan) | 96.3%                       | 92%                 | 0.9 million       |
| Depth 20             | 96.6%                       | 92%                 | 1.9 million       |

So a deep scan finds more, but it is not more often right when it flags a move. The judge had about 300,000 nodes a move with the full network, so it is not far above depth 20 itself. The small differences between 18 and 20 say nothing. Decision D-370.

## Does the faster scan find as much? (Dec 25)

Since D-524 the app looks at every position quickly (depth 11) and searches to depth 14 only around moves that change the win chance. We analyzed 93 games of two public players both ways.

- 104 mistakes are the same. 11 were found only by the old scan, 12 only by the new one.
- A search to depth 24 called 7 of those 11 real, and 11 of those 12.
- The old scan doesn't agree with itself either: run twice, 5 of 30 mistakes changed.

So the numbers above should hold for the new scan too. We have not repeated the big check with it.

## Would the endgame tables help? (Dec 24)

Lichess has free tables with the exact result of every position with 7 pieces or fewer. We compared them with the normal scan (depth 14) on 2,400 random rated Lichess games, 800 to 2400, all but correspondence. 277 of them (12%) reach such an ending.

| Question                                        | Answer                                                                                      |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Games where a verdict on a move would change    | 12 of 2,400, so 1 in 200. That counts the moves of both players                             |
| Moves that would change                         | 19: 15 mistakes the app misses, 4 moves it wrongly calls a mistake                          |
| Did the engine's best move ever spoil a result? | No, in 875 positions                                                                        |
| Puzzle answers                                  | 1,201 moves: 4 good ones rejected, 1 bad one accepted, 42 more got "there is a better move" |

The tables also got one wrong. They don't know the earlier moves, so they call a position won that the third repetition had made a draw. The app gets that right (D-274).

Not built (D-460).

About 50 games were compared position by position. There, every disagreement except that repetition had an engine score between 0.8 and 2.2 pawns. So in the other games we asked the tables only about scores between 0.3 and 6 pawns. A rare error outside that range could be missing from these numbers.

## Is there one clear answer? (Dec 29)

Every third of the 345 judged mistakes, 115 in all. The app's engine compared the best 8 moves at depth 14. A move is good if it loses less than 10 points of win chance against the best one.

| Good moves   | Mistakes |
| ------------ | -------- |
| Exactly one  | 43 (37%) |
| Two          | 21 (18%) |
| Three        | 7 (6%)   |
| Four or more | 44 (38%) |

In 20 of the last group, all 8 moves were good. Comparing 4 moves instead of 8 gives the same answer to "four or more?" in 96%, in 0.5 seconds instead of 1.2. Decision D-550.

## What this does not show

- The games are from Lichess. Its ratings are usually higher than Chess.com ratings for the same player.
- Within one level the numbers rest on 105 to 120 mistakes. A difference of 3 points between two rows can be luck.
- The groups in Deja vu are better, not perfect: up to 4 squares apart, almost half may still have different reasons. The page shows each position with its own explanation.
- The Deja vu rules were chosen and measured on the same 9 players. New players may show slightly different numbers.
- Later moves of long puzzles were not checked.

## Do it again

`apps/web/scripts/check-accuracy.ts` has the steps at the top. It takes about an hour on 4 cores. Run it when the engine, the depth or the limits change.
