import { describe, expect, it } from 'vitest';
import { evalBarWhite, formatEval, lineToSan } from '../src/live-eval';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

describe('formatEval', () => {
  it("writes pawns from White's view with a sign", () => {
    expect(formatEval({ cp: 130 }, START)).toBe('+1.3');
    expect(formatEval({ cp: -45 }, START)).toBe('-0.5');
    expect(formatEval({ cp: 3 }, START)).toBe('0.0');
  });

  it('writes mates', () => {
    expect(formatEval({ mate: 3 }, START)).toBe('#3');
    expect(formatEval({ mate: -2 }, START)).toBe('-#2');
    // The side to move is checkmated: the game is over.
    expect(formatEval({ mate: 0 }, START)).toBe('0-1');
    expect(formatEval({ mate: 0 }, START.replace(' w ', ' b '))).toBe('1-0');
  });
});

describe('evalBarWhite', () => {
  it('is half for an equal position and more for White when White is better', () => {
    expect(evalBarWhite({ cp: 0 }, START)).toBe(50);
    expect(evalBarWhite({ cp: 200 }, START)).toBeGreaterThan(60);
    expect(evalBarWhite({ cp: -200 }, START)).toBeLessThan(40);
  });

  it('fills the bar for a forced mate', () => {
    expect(evalBarWhite({ mate: 4 }, START)).toBe(100);
    expect(evalBarWhite({ mate: -1 }, START)).toBe(0);
    expect(evalBarWhite({ mate: 0 }, AFTER_E4)).toBe(100);
  });
});

describe('lineToSan', () => {
  it('numbers moves like a score sheet, starting on either side', () => {
    expect(lineToSan(START, ['e2e4', 'e7e5', 'g1f3'])).toBe('1. e4 e5 2. Nf3');
    expect(lineToSan(AFTER_E4, ['e7e5', 'g1f3', 'b8c6'])).toBe('1... e5 2. Nf3 Nc6');
  });

  it('stops at an illegal move', () => {
    expect(lineToSan(START, ['e2e4', 'e2e4'])).toBe('1. e4');
  });
});
