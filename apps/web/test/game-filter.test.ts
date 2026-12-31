import { describe, expect, it } from 'vitest';
import type { Game } from '@movetrace/core';
import {
  gameFilterFrom,
  gameFilterParams,
  isFiltered,
  matchesGame,
} from '../src/games/game-filter';

const game = { timeClass: 'blitz', result: 'win', color: 'black', opponent: 'MagnusFan' } as Game;

describe('the filters of the Games page (D-443)', () => {
  it('keeps a filter in the address', () => {
    const f = {
      timeClass: 'rapid',
      result: 'loss',
      color: 'white',
      analyzed: false,
      opponent: 'a b',
    } as const;
    expect(gameFilterFrom(new URLSearchParams(gameFilterParams(f)))).toEqual(f);
  });

  it('leaves out what it does not know', () => {
    const f = gameFilterFrom(new URLSearchParams('tc=hyper&result=x&color=red&analyzed=maybe&vs='));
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
    expect(matchesGame({ color: 'black' }, game, true)).toBe(true);
    expect(matchesGame({ color: 'white' }, game, true)).toBe(false);
    expect(matchesGame({ analyzed: false }, game, true)).toBe(false);
    expect(matchesGame({ opponent: 'hikaru' }, game, true)).toBe(false);
  });

  it('finds the games where a win slipped (D-510)', () => {
    const f = gameFilterFrom(new URLSearchParams('result=slipped'));
    expect(f).toEqual({ result: 'slipped' });
    expect(matchesGame(f, game, true, true)).toBe(true);
    expect(matchesGame(f, game, true)).toBe(false);
  });

  it('finds the games with a brilliant move (D-645)', () => {
    const f = gameFilterFrom(new URLSearchParams('analyzed=brilliant&result=loss'));
    expect(f).toEqual({ result: 'loss', brilliant: true });
    expect(gameFilterFrom(new URLSearchParams(gameFilterParams(f)))).toEqual(f);
    const lost = { ...game, result: 'loss' } as Game;
    expect(matchesGame(f, lost, true, false, true)).toBe(true);
    expect(matchesGame(f, lost, true)).toBe(false);
  });
});
