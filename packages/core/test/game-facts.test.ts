import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import fixture from './fixtures/chesscom-month.json';
import type { Eval } from '../src/eval';
import { pliesFromPgn, type Game } from '../src/game';
import { findMistakes, type PositionAnalysis } from '../src/mistakes';
import {
  errorTactics,
  gameEnding,
  gameFacts,
  isSameMove,
  materialBalance,
  pieceOfSan,
} from '../src/game-facts';
import { positionKey } from '../src/position-key';
import { seededRng } from '../src/random';

const pgns = fixture.games.map((g) => g.pgn);

function game(pgn: string, over: Partial<Game> = {}): Game {
  return {
    id: 'chesscom:1',
    platform: 'chesscom',
    platformGameId: '1',
    account: 'me',
    url: '',
    pgn,
    playedAt: 0,
    timeClass: 'rapid',
    timeControl: '600',
    color: 'white',
    result: 'win',
    opponent: 'x',
    playerRating: 1500,
    opponentRating: 1520,
    openingEco: null,
    ...over,
  };
}

/** A legal move that isn't `played` (or `played` itself when it is the only one). */
function otherMove(fen: string, played: string): string {
  const legal = new Chess(fen).moves({ verbose: true });
  return legal.map((m) => m.from + m.to + (m.promotion ?? '')).find((u) => u !== played) ?? played;
}

describe('isSameMove', () => {
  it('agrees with chess.js for every legal move of real games', () => {
    let checked = 0;
    for (const pgn of pgns)
      for (const p of pliesFromPgn(pgn)) {
        const legal = new Chess(p.fenBefore).moves({ verbose: true });
        for (const m of legal) {
          const uci = m.from + m.to + (m.promotion ?? '');
          if (isSameMove(p.san, uci, positionKey(p.fenBefore)) !== (uci === p.uci))
            throw new Error(`${p.san} against ${uci} in ${p.fenBefore}`);
          checked++;
        }
      }
    expect(checked).toBeGreaterThan(1000);
  });

  it('handles castling, promotion and disambiguation', () => {
    expect(isSameMove('O-O-O', 'e8c8', 'r3k3/8/8/8/8/8/8/4K3 b q -')).toBe(true);
    expect(isSameMove('O-O', 'e8c8', 'r3k2r/8/8/8/8/8/8/4K3 b kq -')).toBe(false);
    const pawn = '8/4P1k1/8/8/8/8/8/4K3 w - -';
    expect(isSameMove('e8=N+', 'e7e8n', pawn)).toBe(true);
    expect(isSameMove('e8=N+', 'e7e8q', pawn)).toBe(false);
    const rooks = '4k3/8/8/8/8/8/8/R4RK1 w - -';
    expect(isSameMove('Rad1', 'a1d1', rooks)).toBe(true);
    expect(isSameMove('Rad1', 'f1d1', rooks)).toBe(false);
  });
});

describe('small readers', () => {
  it('pieceOfSan', () => {
    expect(['e4', 'Nf3', 'O-O', 'Qxd5+', 'exd8=Q'].map(pieceOfSan)).toEqual([
      'pawn',
      'knight',
      'king',
      'queen',
      'pawn',
    ]);
  });

  it('gameEnding reads the words after "won", never the username', () => {
    const tag = (t: string) => `[Termination "${t}"]`;
    expect(gameEnding(tag('checkmate_fan won on time'), 'loss')).toBe('time');
    expect(gameEnding(tag('timelord won by resignation'), 'win')).toBe('resignation');
    expect(gameEnding(tag('x won by checkmate'), 'win')).toBe('checkmate');
    expect(gameEnding(tag('x won - game abandoned'), 'win')).toBe('abandoned');
    expect(gameEnding(tag('Game drawn by repetition'), 'draw')).toBe('draw');
    expect(gameEnding('', 'win')).toBe(null);
  });
});

describe('gameFacts', () => {
  it("reads material from the mover's side, whether queens are on, and both castlings", () => {
    expect(materialBalance('4k3/8/8/8/8/8/PP6/R3K3 w Q -')).toBe(7);
    expect(materialBalance('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -')).toBe(0);
    for (const pgn of pgns) {
      const plies = pliesFromPgn(pgn);
      const keys = plies.map((p) => positionKey(p.fenBefore));
      const positions = [...plies, null].map(() => ({ eval: { cp: 0 }, bestUci: 'a2a3' }));
      const read = (color: 'white' | 'black') =>
        gameFacts(game(pgn, { color }), { depth: 14, positions }, keys)!;
      const white = read('white');
      white.moves.forEach((m, ply) => {
        const sign = ply % 2 === 0 ? 1 : -1;
        expect(m.material).toBeCloseTo(sign * materialBalance(keys[ply]!));
        expect(m.winBefore).toBe(50);
      });
      expect(white.opponentCastling).toBe(read('black').castling);
    }
  });

  it("finds exactly the Mistakes page's errors, for either side", () => {
    // Random evals on real games: the rule has to agree with findMistakes everywhere.
    const random = seededRng(7);
    let errors = 0;
    for (const pgn of pgns) {
      const plies = pliesFromPgn(pgn);
      const positions: PositionAnalysis[] = [...plies, null].map((p) => ({
        eval: { cp: Math.round((random() - 0.5) * 900) } as Eval,
        bestUci: p && (random() < 0.5 ? p.uci : otherMove(p.fenBefore, p.uci)),
      }));
      const keys = plies.map((p) => positionKey(p.fenBefore));
      for (const color of ['white', 'black'] as const) {
        const facts = gameFacts(game(pgn, { color }), { depth: 14, positions }, keys)!;
        const mine = facts.moves.flatMap((m, ply) => (m.mine && m.error ? [ply] : []));
        const expected = findMistakes('g', plies, positions, color);
        expect(mine).toEqual(expected.map((m) => m.ply));
        expect(mine.map((ply) => facts.moves[ply]!.phase)).toEqual(expected.map((m) => m.phase));
        errors += mine.length;
      }
    }
    expect(errors).toBeGreaterThan(20);
  });

  const PGN =
    '[Termination "me won by resignation"]\n\n1. e4 {[%clk 0:03:01]} e5 {[%clk 0:02:50]} 2. Nf3 {[%clk 0:02:53]} Nc6 {[%clk 0:02:40]} 1-0';
  const facts = (cps: number[], over: Partial<Game> = {}) => {
    const plies = pliesFromPgn(PGN);
    return gameFacts(
      game(PGN, { timeControl: '180+2', timeClass: 'blitz', ...over }),
      { depth: 14, positions: cps.map((cp) => ({ eval: { cp }, bestUci: 'a2a3' })) },
      plies.map((p) => positionKey(p.fenBefore)),
    );
  };

  it('reads time spent with the increment, and the share left', () => {
    const f = facts([0, 0, 0, 0, 0])!;
    // 180 + 2 - 181 = 1 second, then 181 + 2 - 173 = 10 seconds.
    expect(f.moves.map((m) => m.spent)).toEqual([1, 12, 10, 12]);
    expect(f.moves[1]!.clockShare).toBeCloseTo(94.4, 1);
    // More than the starting time (from the increment) still counts as all of it.
    expect(f.moves[0]!.clockShare).toBe(100);
    expect(f.ending).toBe('resignation');
    expect(f.castling).toBe('none');
  });

  it('a chance is taken only when the reply keeps the gain', () => {
    // Black's e5 is an error (White jumps to +400).
    const kept = facts([0, 0, 400, 400, 400])!;
    expect(kept.moves.map((m) => m.tookChance)).toEqual([null, null, true, null]);
    const wasted = facts([0, 0, 400, 0, 0])!;
    expect(wasted.moves[2]!.tookChance).toBe(false);
    // White's failure is an error too, so Black then has a chance.
    expect(wasted.moves[3]!.tookChance).toBe(true);
    // The same fact from the other side: Black's error went unpunished only the second time.
    expect(kept.moves[1]!.gotAway).toBe(false);
    expect(wasted.moves[1]!.gotAway).toBe(true);
    expect(wasted.moves[0]!.gotAway).toBe(null);
  });

  it('gives nothing when the pieces do not line up', () => {
    expect(facts([0, 0, 0])).toBe(null);
  });
});

describe('errorTactics (D-250)', () => {
  // White throws the queen away for a pawn; Black takes it. Then Black hangs a knight.
  const PGN = '1. e4 e5 2. Qh5 Nc6 3. Qxe5+ Nxe5 4. d4 Nf3+ 5. gxf3 *';
  const plies = pliesFromPgn(PGN);
  const keys = plies.map((p) => positionKey(p.fenBefore));
  const at = (cp: number, pv: string[]) => ({ eval: { cp }, bestUci: pv[0]!, pv });
  const positions = [
    at(20, ['e2e4']),
    at(20, ['e7e5']),
    at(20, ['g1f3']),
    at(0, ['b8c6']),
    at(0, ['f1c4']),
    at(-500, ['c6e5', 'd2d4', 'e5g6']), // after the queen took
    at(-500, ['d2d4', 'e5g6']),
    at(-500, ['e5g6']),
    at(-100, ['g2f3', 'd7d5']), // after the knight went to f3
    at(-100, ['d7d5']),
  ];

  it('names the tactics of both players exactly as the Mistakes page names yours', () => {
    const g = game(PGN);
    const plain = gameFacts(g, { depth: 14, positions }, keys)!;
    expect(plain.tagged).toBe(false);
    const tactics = errorTactics(plain, PGN, positions, keys);
    const facts = gameFacts(g, { depth: 14, positions }, keys, tactics)!;
    expect(facts.tagged).toBe(true);
    const mistakes = [
      ...findMistakes('g', plies, positions, 'white'),
      ...findMistakes('g', plies, positions, 'black'),
    ];
    expect(mistakes.map((m) => m.ply)).toEqual([4, 7]);
    for (const m of mistakes)
      expect(facts.moves[m.ply]).toMatchObject({ kind: m.kind, drop: m.drop, motifs: m.motifs });
    expect(facts.moves[4]!.motifs).toContain('hanging_piece');
    expect(facts.moves[7]!.motifs).toContain('hanging_piece');
    expect(facts.moves[5]).toMatchObject({ kind: null, drop: 0, motifs: [] });
  });

  it('labels nothing when a move does not fit its position', () => {
    const plain = gameFacts(game(PGN), { depth: 14, positions }, keys)!;
    const wrong = keys.map(() => keys[0]!);
    expect(errorTactics(plain, PGN, positions, wrong)).toEqual({ 4: [], 7: [] });
  });
});
