import { describe, expect, it } from 'vitest';
import { classifyMove, moverOf, type AnalyzedPly } from '../src/classify';
import type { Eval } from '../src/eval';

/** Helper: a White move (ply 0) unless a ply is given. */
function ply(evalBefore: Eval, evalAfter: Eval, plyIndex = 0): AnalyzedPly {
  return { ply: plyIndex, evalBefore, evalAfter, playedUci: 'a2a3', bestUci: 'e2e4' };
}

describe('moverOf', () => {
  it('even plies are White, odd plies are Black', () => {
    expect(moverOf(0)).toBe('white');
    expect(moverOf(1)).toBe('black');
    expect(moverOf(40)).toBe('white');
  });
});

describe('classifyMove', () => {
  it('returns null when the best move was played', () => {
    const p = { ...ply({ cp: 0 }, { cp: -900 }), playedUci: 'e2e4' };
    expect(classifyMove(p)).toBeNull();
  });

  it('returns null for a small loss', () => {
    expect(classifyMove(ply({ cp: 30 }, { cp: 0 }))).toBeNull();
  });

  it('marks a mistake (20 to 30 points of win chance lost)', () => {
    // 0 -> -200 for White is about 50% -> 32%, a drop of about 18... so use -250.
    const r = classifyMove(ply({ cp: 0 }, { cp: -250 }));
    expect(r?.kind).toBe('mistake');
    expect(r!.drop).toBeGreaterThanOrEqual(20);
    expect(r!.drop).toBeLessThan(30);
  });

  it('marks a blunder (30+ points lost)', () => {
    const r = classifyMove(ply({ cp: 50 }, { cp: -400 }));
    expect(r?.kind).toBe('blunder');
  });

  it('scores from the mover’s view: a Black blunder raises White’s eval', () => {
    const r = classifyMove(ply({ cp: 0 }, { cp: 450 }, 1));
    expect(r?.kind).toBe('blunder');
    expect(r!.winBefore).toBeCloseTo(50, 0);
  });

  it('marks a missed win when a winning position becomes equal', () => {
    const r = classifyMove(ply({ cp: 400 }, { cp: 20 }));
    expect(r?.kind).toBe('missed_win');
  });

  it('marks a missed mate that throws the win away as a missed win', () => {
    const r = classifyMove(ply({ mate: 2 }, { cp: 0 }));
    expect(r?.kind).toBe('missed_win');
  });

  it('ignores moves in a position that was already lost', () => {
    expect(classifyMove(ply({ cp: -700 }, { mate: -1 }))).toBeNull();
  });

  it('ignores a slower win when still clearly winning', () => {
    expect(classifyMove(ply({ cp: 900 }, { cp: 450 }))).toBeNull();
    expect(classifyMove(ply({ mate: 3 }, { cp: 800 }))).toBeNull();
  });

  it('still catches throwing away a decided win', () => {
    const r = classifyMove(ply({ cp: 900 }, { cp: -100 }));
    expect(r?.kind).toBe('missed_win');
  });

  it('handles walking into mate', () => {
    expect(classifyMove(ply({ cp: 0 }, { mate: -1 }))?.kind).toBe('blunder');
  });

  it('treats delivering checkmate (mate 0 after the move) as not a mistake', () => {
    // After White mates, Black is to move and is mated: mate 0.
    expect(classifyMove(ply({ cp: 200 }, { mate: 0 }))).toBeNull();
  });
});
