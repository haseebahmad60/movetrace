# Plan v2: sharper training and gamification

Written Dec 16, 2026, after the MVP. Haseeb asked for two things: improve the core feature, and add gamification. He asked me to pick the recommended option at every choice and not stop for questions, so each choice below is recorded in docs/decisions.md (D-026 onward).

The core feature is training on your own repeated mistakes. Right now it has three weak spots:

1. Puzzles are one move long. Finding a good first move is not the same as converting a won position.
2. Deja vu and puzzles live on separate pages. The positions you keep reaching are not trained any harder than one-off mistakes.
3. The Mistakes page is a table. It doesn't tell you what you keep getting wrong.

Gamification should make you come back each day without turning the app into a game about points. So it rewards solving your own puzzles and keeping a daily habit, nothing else.

## Phase E: sharper mistake training

**E1. Multi-move puzzles.** When the best move left you clearly winning, the puzzle continues: the engine plays the opponent's best reply and you have to keep finding good moves.

- Length from the win chance with the best move: 85% or more gives 3 moves, 70% or more gives 2, otherwise 1. A position you should win needs converting; a level position just needs the right idea.
- Every move is checked with the existing "keeps the result" rule against the original win chance. The line ends early on checkmate.
- The engine replies at depth 12 in the browser, so it costs a fraction of a second per move.
- A failed move shows the engine's best move as an arrow, like today.

**E2. Deja vu puzzles.** Mistakes made in a position or pawn structure you reach in 3 or more games get double weight, so they come up more. They carry a "Deja vu" label on the puzzle. The Deja vu page gets a "Practice" button on each pattern that opens the puzzles from that pattern only.

**E3. Mistake insights.** The Mistakes page starts with a short summary of your weak spots: mistakes by phase, by motif, and in time trouble (under a minute on your clock), each compared with your average. For example: "38% of your blunders happen with under a minute left."

Gate E: all three work in the browser, with core tests for line length, deja vu weighting and insights, and the end-to-end test still green.

## Phase F: gamification

Everything is computed from the attempts log that already exists (and already syncs), not stored separately. So XP and streaks can't drift out of step with what you actually did, and nothing new has to sync.

**F1. XP and levels.** A solved puzzle gives XP by kind (mistake 10, blunder 15, missed win 20), plus 5 for each extra move of a multi-move line, and doubles when it was solved on the first try. A failed attempt gives 1 XP for showing up. Level n needs 100 × n × (n − 1) / 2 XP in total, so each level takes 100 XP more than the last.

**F2. Daily goal and streak.** The default goal is 5 puzzles solved a day, changeable on the Account page (3, 5, 10 or 20). The streak counts days in a row with the goal met, in your local time zone. Today still counts as "in progress" until midnight, so the streak doesn't show as broken in the morning.

**F3. Achievements.** About a dozen badges, each one a plain rule over your data: first puzzle solved, 10, 100 and 500 solved, first puzzle retired, 10 retired, a 3-day, 7-day and 30-day streak, 10 solved in a row, a deja vu puzzle solved, a 3-move line solved, 100 games analyzed.

**F4. Where it shows.** A small level and streak counter in the header. A "+15 XP" note after each solve. A new Progress page with the XP bar, today's goal, the streak, a 12-week calendar of active days, and the achievements, both earned and locked.

What is left out on purpose: leaderboards, coins, lives or anything that punishes a missed day beyond resetting the streak. They reward grinding over learning, and leaderboards need other users' data.

Gate F: XP, level, streak, goal and achievements are correct in core tests (including time zone edges) and visible in the app.

## Phase G: sync, tests and notes

- `GET /api/sync/state` also returns attempts, so XP, streaks and achievements come back on a new device. The daily goal syncs as a user setting.
- End-to-end test: solve a puzzle, see XP and the daily goal move.
- Notes for Haseeb: learn notes 15 (multi-move puzzles and insights) and 16 (gamification), decisions, glossary, interview questions, progress.

Gate G: everything above is in CI and documented.
