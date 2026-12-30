# 130. Reading 5,000 games in a second

Decision D-632. Read notes 12 (Deja vu) and 18 (the position keys and their worker) first.

## What it does

After the first import, Deja vu, the openings and the advice on the home page need to know every position you had. For that each game is played through once. "Looking through your games" stood on the page for half a minute, on a phone for more than one. Now it is about two seconds.

## Find out where the time goes

We didn't start with a faster way. We started with a measurement of 400 games:

| What                                     | Time     |
| ---------------------------------------- | -------- |
| Read the games as the app did            | 2,334 ms |
| Only `loadPgn` of chess.js, nothing else | 2,392 ms |
| Give chess.js one move after the other   | 2,373 ms |

All three are the same. So our own code cost nothing, and there was nothing to gain by calling chess.js in another way. One move takes it about 100 microseconds. A game has 66 moves on average, counting both sides, and 4,887 games have 320,000.

Why so long? The text says "Nf3". It doesn't say where the knight came from. chess.js makes a list of all legal moves, about 30. For each one it plays the move, looks if the king is in check, takes the move back and writes down its name. Then it looks for "Nf3" in the list.

That is the right way when a player makes a move, because the move may be wrong. In a game from Chess.com every move is legal already.

## The idea: look back from the target

Stand on f3 and look where a knight could have come from. There are at most eight squares. On one of them is a white knight. Done.

The same works for every piece. A knight has eight jumps and a king eight steps. A bishop, a rook or a queen look along their lines until something stands in the way.

This is about 30 times faster, because it answers the question we have and not a much bigger one.

## Step by step

`quickKeys(pgn)` in `packages/core/src/quick-keys.ts`:

1. `pgnSans` takes the moves out of the text: "e4", "e5", "Nf3".
2. The board is a list of 64 letters. 0 is a8 and 63 is h1, in the order in which a FEN names the squares.
3. Before each move the key is written down: the eight rows, who moves, who may still castle, and the square behind a pawn that can be taken in passing.
4. A move is one of three kinds. `playPiece`, `playPawn` and `castle` each find the start square and give back the new board.
5. Only the rows that changed are written again. The other rows keep their text.

## Three traps

**The pinned knight.** After 1. d4 e6 2. e4 Bb4+ 3. Nc3 Nf6 4. Ne2 the text says only "Ne2", but two knights reach e2. The one on c3 stands between a bishop and its king, so it may not move. chess.js writes no extra letter, because only one move is legal. So `playPiece` plays each candidate and throws out the ones that leave the king in check.

**The pawn that can't be taken.** After a pawn's double step a FEN can name the square behind it. chess.js does so only if an enemy pawn can really take it, by a legal move. The key must do the same, or the same position gets two keys. `passingSquare` tries the capture.

**The rook that is taken.** Castling to the short side is over when the king moves, when the rook on h1 moves, and also when something takes that rook. `CORNERS` covers the last two: any move from or to h1 ends it.

## When it isn't sure

One wrong key would show you a position you never had. So the reader never guesses. If a move fits no piece or two pieces, if a king would stay in check, or if the game starts from a set-up position, it returns `null`. Then `replayKeys` gives that game to chess.js, as before.

This is a useful form for a shortcut: fast for the normal case, and the slow, safe way for the rest.

## How we know that it is right

We didn't check the new keys by looking at them. We had something better, the old way:

- all 4,889 games Haseeb has played, 321,718 positions: every key the same
- 2,713 random games, 508,409 positions: every key the same

Random games are important. They do what nobody plays: four queens, castling into the middle of a fight, a promotion that takes a rook in the corner. `quick-keys.test.ts` plays 30 of them in every test run. It also counts castles, promotions and pawns that can be taken in passing, so a run that never met one of them would fail.

Checking new code against another program that does the same is called **differential testing**. It works well when the old way is slow but trusted.

## Files to read, in this order

1. `packages/core/test/quick-keys.test.ts`: what it must do
2. `packages/core/src/quick-keys.ts`: from the bottom, `quickKeys`, to the top
3. `apps/web/src/data/keys.ts`: the way back to chess.js
4. `fillKeyCache` in `apps/web/src/dejavu/dejavu.ts`: who asks, 100 games at a time

## Common mistakes

- Making something faster before you know what is slow. Here one look at the numbers ruled out three easy ideas.
- Testing the new way only with games you thought of. The pinned knight comes up in one game out of many, and you would not think of the pawn that is pinned along its own row.
- Removing the old way. It is the judge in the tests, and it still reads the games that the new one leaves out.

## Try this

1. In `playPiece`, remove the `.filter` that asks `inCheck`. Which tests fail?
2. Make `passingSquare` return the square always, without looking for a pawn beside it. Many chess programs do that. Which test fails, and what would Deja vu show for 1. e4?
3. Copy the PGN of one of your own games from Chess.com into a new test, and compare `quickKeys` with `slowKeys`. Then change one move into another legal one, for example "Nf3" into "Nh3". What does each of the two say about the rest of the game?
