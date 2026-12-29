# 12. Deja vu: positions and structures you keep reaching

> Since Dec 23, 2026 the page itself works differently: see note 44. This note still explains keys and `findRepeated`, which the puzzle queue uses.

## What it does

It finds the positions and pawn structures you reach in game after game, and shows your record in them (won / drawn / lost, score) and how many mistakes you made exactly there. A position you reach in 18 games and score 30% in is something to study.

## How it works, step by step

1. **Keys.** `positionKey(fen)` drops the two move counters from the FEN, so the same position reached on move 8 or move 10 matches. `structureKey(fen)` keeps only the pawns, so the same pawn skeleton matches whatever the pieces are doing.
2. **Per game, a Set.** `findRepeated()` walks each game's positions from `minPly` on (10 for positions, 20 for structures, because the first moves repeat in every game). It puts each key in a Set, so a position repeated inside one game counts once for that game.
3. **One Map for everything.** For every key in the set, add the game to `Map<key, games[]>`. One pass over all positions: O(total positions). 2,000 games x 80 positions is 160,000 Map updates, which takes well under a second.
4. **Split by color.** Keys are prefixed with your color (`white|...`). Reaching a position as White and as Black are different experiences.
5. **Leave out lost endgames.** A position in an endgame you were already losing doesn't count for that game (note 37, D-086).
6. **Filter and score.** Keep keys seen in 3+ games. Count wins, draws and losses (results are already from your side), compute the score, and count your mistakes with the same key.
7. **Show it.** The Deja vu page builds the game list from Dexie (replaying each PGN with chess.js), runs both searches, and shows the top 50. Clicking a row draws the position from your side.

The server has a second, SQL version for mistakes only: `GET /api/stats/repeated-mistakes` (see note 09 and decision D-021).

## Files to read, in this order

1. `packages/core/src/position-key.ts` and `structure-key.ts`
2. `packages/core/src/deja-vu.ts`
3. `packages/core/test/deja-vu.test.ts`: the Italian Game example
4. `apps/web/src/dejavu/DejaVuPage.tsx`
5. `apps/api/src/routes/stats.ts`: the SQL version

## Behind the scenes

- **Hashing:** a Map is a hash table. Looking up a key takes about the same time whether the map has 10 or 100,000 entries. Comparing every position with every other would be O(n²): 160,000² is far too slow.
- **Why the en passant field stays in the key:** it changes which moves are legal, so two boards with a different en passant square are different positions. chess.js only writes it when a capture is actually possible, so it doesn't split positions needlessly.
- **Why not compare whole boards for structures:** two middlegames with the same pawns usually call for the same plans (where to attack, which breaks to play), even if the pieces are on other squares.

## Common mistakes

- Counting a position once per occurrence instead of once per game. A position repeated three times in one game (a repetition draw) would look like "deja vu".
- Forgetting to skip the opening plies: the starting position would top the list.
- Mixing White and Black games in one record.

## Try this

1. Set `minGames` to 2 in the page and see how the list changes.
2. Add an "opening" column with the ECO code of the first game in each group.
3. How would you find structures where you score badly, at least 5 games, sorted by score? Write it with the existing `RepeatedPattern` fields.
