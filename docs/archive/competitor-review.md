# What the apps Haseeb listed do well, and what Movetrace takes

Written Dec 16, 2026. I read each app's own pages, store listings, reviews and, for the open-source ones, the code. Most claims about the commercial apps come from their own marketing, so treat their numbers (like "users improve 40% faster") as claims, not facts.

The apps fall into four groups:

- **Training from your own games:** Lichess "Learn from your mistakes", Chess Coach (ln-dev7), Chess Self-Coach, Chessli, Chessigma, Aimchess.
- **Opening repertoire trainers:** Chessbook, Chessdriller, Opening Scanner, Chess.com Move Trainer.
- **Puzzle methods:** Woodpecker apps, blunder.clinic, neilgd's positional puzzles.
- **Explanations:** DecodeChess, Chess Professor, Knightly.

## Feature by feature

### Importing games

**Best: Chessigma and Aimchess.** You connect a Chess.com or Lichess account once, and new games come in on their own. Chessigma reads the last 12 months.

**Movetrace:** several Chess.com accounts, filters, rate limits respected, all in your browser. The gap is automatic updates.

**Take:** an "Import new games" button on the Overview that fetches only games since the last import. We already store the last import date, so this is cheap. _Built in this round? No. Next._

### Finding mistakes

**Best: Lichess.** Free, server-side Stockfish, and a clean rule: mistakes are measured by lost win chance, not centipawns. Its game accuracy is the number players trust.

**Movetrace:** same win-chance rule and the same accuracy formula (D-032), running in your browser, so nothing is uploaded and it's free to run.

**Take:** already taken.

### Puzzles and spaced repetition

**Best: Chess Self-Coach** (open source) for training on your own blunders with spaced repetition, and **Chessbook** for the scheduling itself, which is invisible: it just asks the ones you get wrong more often. **Woodpecker apps** (Disco Chess, ChessWoodie) drill the same set in faster and faster cycles.

**Movetrace:** puzzles from your own blunders, mistakes and missed wins, weighted by how bad they were, multi-move lines, and a schedule that retires puzzles after 4 solves in a row.

**Take:** nothing urgent. Our schedule already works like Chessbook's. A Woodpecker-style "drill this set again" mode on top of deja vu patterns would be a good later feature.

### Deja vu (positions and structures you keep reaching)

**Nobody does this as a headline feature.** Chessbook and Opening Scanner come closest from the opening side: they show where your repertoire has holes. **Lichess Insights** is the strongest for slicing your data: you pick a measure and a dimension (color, opening, time control, phase), and it draws a chart.

**Take:** Lichess Insights' filters. _Built in this round:_ deja vu now filters by color, time control, period, opening, result and minimum games, and sorts by most games, lowest score or most mistakes.

### Weak spots and the player report

**Best: Chessigma** has a six-part player report: Overview, Blunders, Clock, Tactics, **Conversion**, Openings. It also has a "blind spot" heatmap. **Aimchess** compares you with players at your rating in six areas, one of which is "advantage capitalization".

**Movetrace:** weak spots by phase, kind and motif, plus clock time on every mistake.

**Take:** conversion. It's a weakness many club players have: they get winning positions and don't win. _Built in this round:_ a "Converted" tile on the Overview, the share of games you won after reaching a winning position (80% win chance or more).

**Later:** a clock section (blunders when you had little time left vs plenty). The data is already stored.

**Not taken:** the rating comparison. It needs data from thousands of other players.

### Gamification

**Best: Chess.com and Lichess puzzle streaks**, and blunder.clinic's small daily set (two easy, two medium, two hard). A fixed small daily task is easy to keep up.

**Movetrace:** XP, levels, a daily goal you choose, streaks, achievements.

**Take:** nothing new now. Our daily goal already works like blunder.clinic's daily set.

### Explanations

**Best: DecodeChess** and the AI coaches explain why a move is bad in words.

**Not taken:** it needs an AI model or a much larger rule system. Lessons and AI coaching are out of scope in CLAUDE.md.

## Recommended next steps, in order

1. **Import new games in one click** from the Overview.
2. **A clock report:** how many of your blunders come with under a minute left, by time control.
3. **Opening report:** score and accuracy per opening family. Deja vu already computes the family, so this is a table.
4. **Drill a deja vu pattern as a set** (Woodpecker style): replay all puzzles from one pattern until you get them all right.

## Sources

- [Aimchess](https://aimchess.com), [Aimchess review on Chess.com](https://www.chess.com/blog/SheldonOfOsaka/aimchess-a-review)
- [Chessbook on the App Store](https://apps.apple.com/us/app/-/id6466343415), [Chessbook review](https://64squares.substack.com/p/chessbook-review)
- [Chessigma on Google Play](https://play.google.com/store/apps/details?id=com.chessigma.app), [Chessigma Supercoach](https://chessigma.com/supercoach)
- [Chess Self-Coach](https://pypi.org/project/chess-self-coach/), [blunder.clinic on Lichess](https://lichess.org/@/fruitdealer2002/blog/blunderclinic-dont-blunder/oNSyIUBb)
- [Lichess Insights](https://lichess.org/@/lichess/blog/chess-insights/VmZbaigA), [Lichess "Learn from your mistakes"](https://lichess.org/@/lichess/blog/learn-from-your-mistakes/WFvLpiQA)
- [The Woodpecker method, data-driven take](https://lichess.org/@/zig_zag_zug_zwang/blog/a-data-driven-approach-to-chess-improvement-part-1-srs--woodpecker-method/i2k8ZqAn), [Disco Chess](https://www.producthunt.com/products/disco-chess)
- Chess Coach (ln-dev7) and Lichess's AccuracyPercent.scala: read in the earlier usability round (docs/archive/usability-review.md).
