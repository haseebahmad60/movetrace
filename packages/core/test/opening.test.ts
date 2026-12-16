import { describe, expect, it } from 'vitest';
import { openingFamily } from '../src/opening';

const url = (path: string) => `[ECO "B90"]\n[ECOUrl "https://www.chess.com/openings/${path}"]\n`;

describe('openingFamily', () => {
  it.each([
    ['Sicilian-Defense-Najdorf-Variation-6.Be3', 'Sicilian Defense'],
    ['English-Opening-Great-Snake-Variation', 'English Opening'],
    ['Modern-Defense-Bishop-Attack-3...d6-4.Nf3', 'Modern Defense'],
    ['Italian-Game-Two-Knights-Defense', 'Italian Game'],
    ['Queens-Pawn-Opening-Zukertort-Variation', "Queen's Pawn Opening"],
    ['Caro-Kann-Defense-Advance-Variation', 'Caro Kann Defense'],
    ['Alekhines-Defense-Modern-Variation', "Alekhine's Defense"],
    ['Bishops-Opening-Berlin-Defense', "Bishop's Opening"],
  ])('%s is %s', (path, family) => {
    expect(openingFamily(url(path))).toBe(family);
  });

  it('falls back to the ECO group', () => {
    expect(openingFamily('[ECO "C42"]\n')).toBe('Open games and French (ECO C)');
  });

  it('is null without either', () => {
    expect(openingFamily('[Event "x"]\n')).toBeNull();
  });
});
