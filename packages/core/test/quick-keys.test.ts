import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { pliesFromPgn, positionKey, quickKeys, seededRng } from '../src/index';
import fixture from './fixtures/chesscom-month.json';

/** What chess.js says about the same game. The quick reader must agree letter by letter. */
const slowKeys = (pgn: string) => pliesFromPgn(pgn).map((p) => positionKey(p.fenBefore));
/** The last part of the last key: castling rights, and the pawn that can be taken in passing. */
const lastRights = (pgn: string) => quickKeys(pgn)!.at(-1)!.split(' ').slice(2).join(' ');

describe('quickKeys', () => {
  it('gives the keys chess.js gives, over random games', () => {
    const rng = seededRng(7);
    const seen = { castles: 0, promotes: 0, passing: 0, twoCouldGo: 0 };
    for (let n = 0; n < 30; n++) {
      const chess = new Chess();
      const right: string[] = [];
      while (right.length < 160 && !chess.isGameOver()) {
        right.push(positionKey(chess.fen()));
        if (!right.at(-1)!.endsWith(' -')) seen.passing++;
        // Pieces first in one game and pawns in the next, so that every kind of move comes up.
        const all = chess.moves();
        const liked = all.filter((san) => (n % 2 ? /^[a-h]/ : /^(O|[NB])/).test(san));
        const pick = liked.length && rng() < 0.6 ? liked : all;
        const san = pick.find((s) => s[0] === 'O') ?? pick[Math.floor(rng() * pick.length)]!;
        chess.move(san);
        if (san[0] === 'O') seen.castles++;
        if (san.includes('=')) seen.promotes++;
        if (/^[NBRQK][a-h1-8]{1,2}x?[a-h][1-8]/.test(san)) seen.twoCouldGo++;
      }
      expect(quickKeys(chess.pgn())).toEqual(right);
    }
    expect(Math.min(...Object.values(seen)), JSON.stringify(seen)).toBeGreaterThan(5);
  }, 30_000);

  it('gives the keys chess.js gives, over games as Chess.com writes them', () => {
    const pgns = fixture.games.map((g) => g.pgn);
    expect(pgns.length).toBeGreaterThan(0);
    for (const pgn of pgns) expect(quickKeys(pgn)).toEqual(slowKeys(pgn));
  });

  it('knows that a pinned knight is not the one that moved', () => {
    // Both knights seem to reach e2, but the one on c3 stands between the bishop and the king.
    const pgn = '1. d4 e6 2. e4 Bb4+ 3. Nc3 Nf6 4. Ne2 O-O *';
    expect(quickKeys(pgn)).toEqual(slowKeys(pgn));
    expect(quickKeys(pgn)!.at(-1)).toContain('/PPP1NPPP/R1BQKB1R b');
  });

  it('names the square behind a pawn only when the pawn can be taken there', () => {
    expect(lastRights('1. e4 a6 *')).toBe('KQkq -');
    expect(lastRights('1. e4 a6 2. e5 d5 3. a3 *')).toBe('KQkq d6');
    // The pawn on e5 may not take: it stands between the queen on e7 and its own king.
    const pinned = '1. e4 e5 2. d4 exd4 3. e5 Qe7 4. Nf3 d5 5. a3 *';
    expect(lastRights(pinned)).toBe('KQkq -');
    expect(quickKeys(pinned)).toEqual(slowKeys(pinned));
  });

  it('takes a pawn in passing', () => {
    const pgn = '1. e4 a6 2. e5 d5 3. exd6 cxd6 *';
    expect(quickKeys(pgn)).toEqual(slowKeys(pgn));
    expect(quickKeys(pgn)!.at(-1)).toBe('rnbqkbnr/1pp1pppp/p2P4/8/8/8/PPPP1PPP/RNBQKBNR b KQkq -');
  });

  it('keeps the right to castle until the king or that rook has moved or is taken', () => {
    expect(lastRights('1. a4 a5 2. Ra3 Ra6 3. Ra1 Ra8 4. b3 *')).toBe('Kk -');
    expect(lastRights('1. e4 e5 2. Ke2 Ke7 3. Ke1 Ke8 4. a3 *')).toBe('- -');
    expect(lastRights('1. g3 b6 2. f3 Bb7 3. a3 Bxf3 4. a4 Bxh1 5. a5 *')).toBe('Qkq -');
  });

  it('leaves to chess.js what it is not sure about', () => {
    // Its moves would fit the usual start too, and all its keys would be wrong.
    const setUp = '[SetUp "1"]\n[FEN "4k3/4p3/8/8/8/8/4P3/4K3 w - - 0 1"]\n\n1. e4 e5 *';
    expect(quickKeys(setUp)).toBeNull();
    // Not legal: a king that jumps, a pawn that takes nothing, a king that castles through check.
    expect(quickKeys('1. e4 e5 2. Ke3 *')).toBeNull();
    expect(quickKeys('1. e4 e5 2. exd5 *')).toBeNull();
    expect(quickKeys('1. e4 b6 2. Nf3 Ba6 3. g3 Bxf1 4. a3 Ba6 5. O-O *')).toBeNull();
    // Both knights may go to d2, and the text doesn't say which one did.
    expect(quickKeys('1. Nf3 a6 2. d3 a5 3. Nd2 *')).toBeNull();
    // Legal, but written in another way.
    expect(quickKeys('1. e2e4 e5 *')).toBeNull();
  });

  it('gives no keys for a game without moves', () => {
    expect(quickKeys('[Event "Live Chess"]\n\n0-1')).toEqual([]);
  });
});
