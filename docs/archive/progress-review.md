# Does the Progress page tell the truth? (Dec 24, 2026)

Haseeb asked for research and a critical look at Progress, and to make it better. This is what was wrong, how we know, and what changed. Decisions D-390 to D-392. Learn note 85 explains the code.

## In short

- **"Are you improving?" was answered with a number that can't answer it.** The old page compared the accuracy of 20 games with the 20 before. For rapid games, that only notices a jump of about 680 rating points.
- **The number that can answer it was missing.** Every imported game has your rating in it. The page didn't show it.
- **Now the rating answers,** next to how far luck alone moves a rating. We checked that rule on the 3.4 million games that Lichess published for 2013.
- **Below that you see what changed in your moves,** part by part. A change is only called better or worse when it is very unlikely to be luck.
- **Practice now shows results too:** how many of your own mistakes you have learned.

One real player shows the difference, with a gain of 233 rating points over 819 rapid games. The old page said "About the same" and showed a red "Down 0.6 points". The new page says that the rating is up 233 points over all games, and that this is more than luck.

## What was wrong

| #   | Problem                                                                                                                     | How we know                                                |
| --- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 1   | "Are you improving?" came from accuracy, 20 games against 20.                                                               | Measured on 1,080 Lichess games, next section              |
| 2   | The rating was nowhere on the page. Games without an analysis didn't count at all.                                          | Read the page and its code                                 |
| 3   | Changes were red or green, with "could still be normal variation" next to them. The color says one thing, the text another. | The player above: a red "Up 2 (1 to 3)" for hanging pieces |
| 4   | Nothing said which part of the play changed. The opening? The endgame? Time trouble?                                        | Read the page                                              |
| 5   | "A pawn structure you went wrong in 9 times", without saying which one.                                                     | Read the page. Deja vu shows it with a board.              |
| 6   | The time control was forgotten when you switched to another view.                                                           | Clicked through it                                         |
| 7   | The table of tactics mixed all time controls and always used 20 games, whatever you had chosen above it.                    | Read the code                                              |
| 8   | On a phone, the text in the charts was about 7 pixels high. The dots could not be opened.                                   | Pictures at phone size                                     |
| 9   | Practice showed effort only (XP, streak), not what it brought.                                                              | Read the page                                              |
| 10  | The sums ran on the page itself and froze it for 0.7 to 0.8 seconds.                                                        | Measured with 1,680 analyzed games                         |

The card "Are you improving?" on the home page had problem 1 too.

## Why accuracy can't answer it

Stronger players are more accurate, but only a little. And the accuracy of one game jumps around a lot. We measured both on the 1,080 Lichess games that the Tutor uses.

|        | 100 rating points more are worth | One game swings by | 20 against 20 games notice | 100 against 100 notice | Games needed on each side to notice 100 rating points |
| ------ | -------------------------------- | ------------------ | -------------------------- | ---------------------- | ----------------------------------------------------- |
| Rapid  | 0.48 points of accuracy          | 5.2 points         | 682 rating points          | 305                    | about 930                                             |
| Blitz  | 0.32                             | 4.8                | 952                        | 426                    | about 1,800                                           |
| Bullet | 0.25                             | 5.5                | 1,362                      | 609                    | about 3,700                                           |

So say you gain 100 points in rapid, which is a lot. The old page would tell you "better" in about 4 of 100 cases. Someone who didn't change at all reads it in about 2 of 100.

Accuracy also depends on the game. An easy win in 20 moves gives a high number, a hard draw a low one.

## Why the rating can

A rating counts every game, also those without an analysis, and the strength of your opponents is already in it. But it moves by luck too. [Chess.com writes](https://www.chess.com/article/view/why-your-rating-swings-more-than-you-think) that swings of around 125 points can be just luck. [A Lichess user](https://lichess.org/@/jarro_2783/blog/rating-variance-over-a-large-number-of-games/HjNCz0Ug) simulated a player of constant strength and saw swings of more than 100 points.

So the page needs to know how far luck goes. That can be worked out:

- One win or loss moves the rating by a step. Many steps up and down by luck make a random walk, so the swing grows with the number of games.
- The rating also gets pulled back. When it is above your real strength, you are expected to win more than you do. So after some hundred games the swing stops growing.

With the usual step of a Chess.com player (8 points for a win against an equal opponent), luck alone moves the rating by up to about 65 points over 20 games, 90 over 50, 100 over 100, and 105 over 200. Up to this is what the page calls luck. It goes beyond that in about 1 of 20 cases.

**Is that true for real players?** We took the 3.4 million rated games that Lichess published for 2013, followed 5,143 ratings through 200 games or more, and cut them into pieces.

| Length of a piece | Pieces  | Real swing next to our formula |
| ----------------- | ------- | ------------------------------ |
| 20 games          | 142,857 | 0.99 times                     |
| 50 games          | 55,589  | 1.05 times                     |
| 100 games         | 26,411  | 1.13 times                     |
| 200 games         | 11,816  | 1.23 times                     |

Over 20 games nobody changes much, so there the formula has to fit, and it does. Over 200 games the real swing is larger. That is what you expect when some players really get better or worse.

The page's own code then read the last 100 games of 5,146 such rating histories like this: 5% clearly up, 17% probably up, 59% level, 14% probably down, 5% clearly down. Over all their games, 27% are clearly up. So "holding your level" will be the usual answer. That is honest, and it is why the page always adds the long view.

## How often does the page call luck a change?

For the moves, "better" and "worse" also need a limit. We took the analyzed games of two real players (210 and 110) and put them in random order, again and again. Then nothing can have changed, and every "clearly" is a false alarm.

| A change counts from                            | Views with a false alarm |
| ----------------------------------------------- | ------------------------ |
| 2.5 times the usual difference (like the Tutor) | 12 to 15 of 100          |
| **3 times the usual difference (the page now)** | **3 to 5 of 100**        |

The limit is strict because the page compares about ten things at once. With ten tries, luck gets ten chances.

## What other sites do

- **Chess.com** shows a rating chart, best win, streaks and the results per time control ([its help page](https://support.chess.com/en/articles/8705902-what-does-my-stats-page-show)). [Advanced stats](https://support.chess.com/en/articles/15451190-how-do-i-use-advanced-stats) need its Diamond membership. We found nothing there that says whether a change is luck.
- **Lichess** has a rating chart, best wins, streaks and the progress over the last 12 games. Its [forum](https://lichess.org/forum/general-chess-discussion/how-to-evaluate-my-chess-progress) asks our question too.
- **Aimchess** compares you with others of your rating. [A review](https://www.chess.com/blog/SheldonOfOsaka/aimchess-a-review) names a price of about 15 dollars a month and nothing about progress over time.
- Another Lichess user [analyzed 35,000 games](https://lichess.org/@/lucb3/blog/do-stronger-players-play-more-accurately-i-analyzed-35000-games-to-find-out/Ml0nRybj): accuracy does rise with the rating. That fits with our table.

We took the rating chart, best win and streak from them. The gray area in the chart (what luck alone can do) and the limit for "better" are our own.

## The page now

| Before                                    | Now                                                                                                                |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Accuracy of 20 against 20 games           | The rating over the last 20, 50, 100, 200 or all games, with what luck can do as a gray area                       |
| Needs an analysis                         | There right after an import                                                                                        |
| "About the same"                          | What happened first ("went up 7 points in your last 100 games"), then if luck can do that                          |
| Four numbers with "normal swing"          | Accuracy and blunders with their charts, then a table: opening, middlegame, endgame, errors, time trouble, chances |
| A table of tactics over all time controls | The tactics of the chosen time control and number of games, folded in unless one changed clearly                   |
| Red and green for everything              | Color only for a clear change                                                                                      |
| Choices forgotten                         | Time control and number of games stay in the address, also for Insights and Tutor                                  |
| Tiny text on phones, dead dots            | Same text size on every screen, and a click on a game opens its review                                             |
| Practice: XP, goal, streak                | The same, plus how many mistakes you have learned. The card about practice in later games moved here from Trends   |
| Frozen for 0.7 to 0.8 seconds             | Longest block under 0.1 seconds. The rating is there after 0.5 seconds, before it was 1.2 for the first number     |

The speed was measured with 1,680 analyzed games and a processor slowed down 3 times.

## What we don't know

- **Your own games were not tried.** The tests used public games.
- **The 3.4 million games are from Lichess in 2013.** Chess.com counts ratings in its own way. The page reads the size of a step from your own games, so it adapts, but that is not proven for Chess.com.
- **"Holding your level" is not proof that nothing changed.** Over 100 games, a real gain of 50 points looks like luck. More games will tell.
- **A rating compares you with other players.** If they all get better as fast as you, it stands still.
- **Unrated games are guessed.** Chess.com's list has them, but the import doesn't save which ones they are. We leave a game out when its result should have moved the rating and didn't.
- The home page's advice told one test player "it costs you about 0.0 points every 20 games". That is another part of the app, and it was fixed later (D-410).
