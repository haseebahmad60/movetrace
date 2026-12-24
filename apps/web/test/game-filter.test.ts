import { describe, expect, it } from 'vitest';
import type { Game } from '@movetrace/core';
import { gameFilterFrom, gameFilterParams, isFiltered, matchesGame } from '../src/game-filter';

const game = { timeClass: 'blitz', result: 'win', opponent: 'MagnusFan' } as Game;

describe('the filters of the Games page (D-443)', () => {
  it('keeps a filter in the address', () => {
    const f = { timeClass: 'rapid', result: 'loss', analyzed: false, opponent: 'a b' } as const;
    expect(gameFilterFrom(new URLSearchParams(gameFilterParams(f)))).toEqual(f);
  });

  it('leaves out what it does not know', () => {
    const f = gameFilterFrom(new URLSearchParams('tc=hyper&result=x&analyzed=maybe&vs='));
    expect(f).toEqual({});
    expect(isFiltered(f)).toBe(false);
  });

  it('needs every part to match', () => {
    expect(matchesGame({}, game, false)).toBe(true);
    expect(
      matchesGame({ timeClass: 'blitz', result: 'win', opponent: ' magnus' }, game, true),
    ).toBe(true);
    expect(matchesGame({ timeClass: 'rapid' }, game, true)).toBe(false);
    expect(matchesGame({ result: 'draw' }, game, true)).toBe(false);
    expect(matchesGame({ analyzed: false }, game, true)).toBe(false);
    expect(matchesGame({ opponent: 'hikaru' }, game, true)).toBe(false);
  });
});
