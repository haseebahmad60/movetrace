import { describe, expect, it } from 'vitest';
import { pliesFromPgn, positionKey } from '@movetrace/core';
import { loadOpeningNames, withoutEco } from '../src/openings/opening-names';

describe('opening names (D-093)', () => {
  it('are found by the same key a replayed game gives', async () => {
    const names = await loadOpeningNames();
    const nameAfter = (pgn: string) => names[positionKey(pliesFromPgn(pgn).at(-1)!.fenAfter)];
    expect(nameAfter('1. e4 e5 2. Nf3 Nc6 3. Bc4 *')).toBe('C50 Italian Game');
    // Another move order that reaches the same position.
    expect(nameAfter('1. Nf3 Nc6 2. e4 e5 3. Bc4 *')).toBe('C50 Italian Game');
    expect(nameAfter('1. a4 h5 2. a5 h4 *')).toBeUndefined();
    expect(Object.keys(names).length).toBeGreaterThan(3500);
    expect(withoutEco('C50 Italian Game')).toBe('Italian Game');
  });
});
