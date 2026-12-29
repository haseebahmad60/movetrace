# Plan v3: what to improve next

Written Dec 25, 2026. Haseeb asked what else to improve, for a plan, and to start building it. He wants a few useful things and not a pile of features, so most of this makes existing parts better. Only step 1 is new.

All six steps are live since Dec 25. The numbers here are the final ones. Some in the first version of the plan were estimates.

## In short

1. An exercise for the wins you let slip: play your own game on from where you were winning.
2. Deja vu for all your games, minutes after an import. Before, it only knew the games you had analyzed.
3. Analysis in about a third less time, with mistakes found just as well.
4. Daily puzzles that prefer recent games.
5. New games fetched and analyzed when you open the app. It asks once after an import.
6. A drill for every opening mistake you repeat.

## What I measured

I ran the app with the public games of two real Chess.com players. Player A is rated about 1900, player B about 1650. A point is a game: a win is 1, a draw is half.

|                                                         | Player A  | Player B |
| ------------------------------------------------------- | --------- | -------- |
| Games, and how many the app had analyzed                | 874, 210  | 606, 110 |
| Games with a winning position that they didn't win      | 74 of 399 | 25 of 55 |
| Points that cost, per 20 games                          | 2.4       | 4.0      |
| Points the home page's advice was worth, per 20 games   | 0.06      | 0.13     |
| Repeated mistakes Deja vu showed before                 | 2         | 4        |
| Repeated mistakes after a two-minute check of all games | 12        | 14       |

The two rows about winning positions use 521 of player A's games, because I analyzed 311 more. I also used every page on a laptop and a phone screen, read the code and the notes of every earlier pass, and looked at the error reports of two weeks. None were open.

## The steps, most useful first

### 1. Win the games you let slip (D-525, note 103)

Player B had a winning position in 55 of 110 games and didn't win 25 of them. Their opponents failed about as often, so this is normal at that level. That is why getting better at it wins points.

The app already turned the moment it went wrong into a one-move puzzle. Coaches recommend [setting up the position and playing it out against an engine](https://chesschatter.substack.com/p/convert-winning-positions) for 10 to 15 moves. The new exercise does that with your own games. It starts up to three moves before the win slipped, so you don't know which move is the critical one. Stockfish defends. Stay winning for 10 moves, or give mate. When you slip again, it says so and you take the move back. The home page offers one game a day.

A deeper search checked the starting positions: 98 of 99 are winning. The one that isn't is taken off the list when you open it.

### 2. Deja vu for all your games (D-520 to D-522, note 100)

Deja vu could only say what a repeated move costs you in games that were analyzed. 2,150 games would need about four and a half hours on Haseeb's laptop, so most of what he repeats stayed hidden.

The positions you repeat are few. For 874 games it takes 1,346 searches to judge every move played in them, against 64,286 for a full analysis. That took two and a half minutes with one engine. On 2,169 moves the verdict was the same as in the full analysis 99.9% of the time. The check runs by itself after an import and when you open Deja vu or Openings.

### 3. Analysis in a third less time (D-524, note 102)

Every position got the same long search, also where nothing happens. Now the engine takes a quick look at all positions first, and searches again at full depth only around moves that change your winning chances.

On 93 games this took 60% of the time. In a real browser, with 20 games, it was 72%: 43 seconds instead of 60. The two ways disagreed on 23 of about 115 mistakes, nearly all close to the 20-point limit. A much deeper search called 11 of the 12 mistakes real that only the new way found, and 7 of the 11 that only the old way found.

### 4. Daily puzzles from recent games (D-526, note 104)

With 521 analyzed games, the first five puzzles of a day came from games a median of 260 games ago. Only 10% were from the last 50. New puzzles were picked by how much the mistake cost, and nothing else.

Now a puzzle's chance also halves with every 100 games played since. The median is 74 games ago, and 36% come from the last 50. The mistakes are about as serious as before (36 points instead of 38).

### 5. New games ready when you open the app (D-527 and D-528, note 105)

The app could already fetch and analyze new games by itself. The switch was off and deep in Settings. Now it asks once, after an import by hand. Coming back to a tab after an hour counts as opening the app, and an analysis that was cut off goes on. The home page keeps its headline and button while the new games are analyzed.

### 6. A drill for every repeated opening mistake (D-523, note 101)

The Openings page listed mistakes you repeat, but only the expensive ones had a practice button, and its numbers were not the ones on the Deja vu page. Now both pages use one function, and every mistake has the drill.

## After it went live: a test with Haseeb's games

Haseeb allowed api.chess.com, so all 4,881 of his games could be tried. That is more than twice as many as in any test before. Four faults showed up, all fixed:

- Deja vu counted one wrong move in many entries (D-529).
- It froze for 1.5 seconds when it opened and at every filter (D-530).
- Its list jumped to the top when you opened an entry (D-531).
- During an analysis the pages got slower with every game, and Deja vu didn't open (D-532, D-533).

Learn note 106 tells how they were found and measured.

## What to leave out

| Idea                                           | Why not                                                                               |
| ---------------------------------------------- | ------------------------------------------------------------------------------------- |
| Endgame tables                                 | They change the verdict in 1 game of 200, and Haseeb said no                          |
| An AI coach that writes explanations           | Every answer costs money, and Haseeb said no to lessons and tips                      |
| Reusing the engine's work on opening positions | It would save about 1 position in 10                                                  |
| Dropping puzzles that look easy                | How deep the engine has to search says little about how hard a puzzle is for a person |
| A lower limit for what counts as a mistake     | More puzzles, but about smaller things. There are more than anyone can solve already  |
| Syncing the engine's analysis to the account   | With steps 2 and 3 a second computer catches up by itself                             |

## What only Haseeb can decide

- Import from Lichess, or from a file with games. It would open the app to people who don't play on Chess.com. CLAUDE.md leaves it out.
- Reset a forgotten password by email. That needs a free account at an email service.

## Sources

- A player with 10,000 games asked for a free program that finds the mistakes they repeat, and [nobody in the thread knew one](https://www.chess.com/forum/view/game-analysis/how-to-use-a-program-to-identify-common-move-errors-you-ve-repeatedly-made).
- AuditChess reads 1,000 games in under 40 seconds. In [its thread](https://www.chess.com/forum/view/game-analysis/i-got-tired-of-reviewing-one-game-at-a-time-so-i-built-something-different) users asked which games had really been analyzed, and wanted their repeated bad moves marked with engine scores.
- Aimchess trains "advantage capitalization" for [about $15 a month](https://www.chess.com/blog/SheldonOfOsaka/aimchess-a-review), by [replaying your past games against the computer](https://www.chess.com/forum/view/general/how-to-improve-my-advantage-capitalization-besides-doing-cpu-training-on-my-past-games).
- Coach Dalton Perrine on [playing out your own winning positions](https://chesschatter.substack.com/p/convert-winning-positions), and grandmaster Noël Studer on [why this needs training](https://nextlevelchess.com/winning-won-position/).
- How accurate the app's own analysis is: [accuracy-check.md](../accuracy-check.md).
