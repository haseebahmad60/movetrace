# 07. Tagging mistakes: phase, clock and motifs

## What it does

Every mistake gets labels that explain it: when in the game it happened (phase), how much time you had left (clock), and which tactical idea was involved (motif). Later these labels let the app say "you keep hanging pieces in time trouble".

## How it works, step by step

1. **Clock.** Chess.com PGNs have a comment after every move like `{[%clk 0:09:56.5]}`. `parseClocks()` reads them in order with a regular expression and turns each into seconds. `pliesFromPgn()` attaches clock i to ply i, but only if the count matches the number of moves (otherwise the clocks can't be trusted, and we use null).
2. **Phase.** `gamePhase(fen, ply)` counts piece material (knights and bishops 3, rooks 5, queens 9). 26 or less means endgame. Otherwise the first 24 plies (12 moves) are the opening. Everything else is the middlegame.
3. **Motifs.** `detectMotifs()` replays your mistake with chess.js, then looks at the engine's best reply for the opponent (the "refutation", which is the best move in the position after your mistake). Four checks:
   - **missed mate**: you had a forced mate before the move and not after.
   - **hanging piece**: the refutation captures a piece of yours (not a pawn) that was undefended, or worth more than the piece capturing it.
   - **fork**: after the refutation, the moved piece attacks two or more of your pieces that are each worth more than it, or your king.
   - **back rank**: the opponent now has mate in 3 or less, your king is on its first rank, and the refutation is a rook or queen landing on that rank.
4. **Position and structure keys.** `positionKey` is the FEN without move counters. `structureKey` keeps only the pawns. They're saved with every mistake for the deja vu feature in Phase C.

## Files to read, in this order

1. `packages/core/src/game.ts`: `parseClocks`, `pliesFromPgn`
2. `packages/core/src/phase.ts`
3. `packages/core/src/motifs.ts`: one small function per motif
4. `packages/core/test/motifs.test.ts`: each test has a tiny position you can set up on a real board
5. `packages/core/src/structure-key.ts`

## Behind the scenes

These are heuristics: simple rules that are right most of the time. A real "fork" detector would check whether the opponent wins material after all the follow-up moves. Ours only looks one move ahead. That's fine for grouping mistakes, and much simpler. Each rule is its own exported function, so it can be tested alone and improved later without touching the others.

chess.js's `attackers(square, color)` does the heavy lifting: it lists which pieces of a color attack a square.

## Common mistakes

- Looking for the motif in the position before your mistake. The motif is in how the opponent punishes it, so it's in the position after.
- Counting pawn captures as "hanging piece". Losing a pawn is common and would drown out the real cases.
- Forgetting that the refutation is null on the game's last move.

## Try this

1. Write a test for a pawn fork (a pawn attacking a knight and a bishop). Does `isFork` already handle it?
2. Add a `pin` motif. Hint: after the refutation, is one of your pieces attacked and unable to move without exposing a more valuable piece behind it?
3. Change the endgame limit from 26 to 20. Which test fails?
