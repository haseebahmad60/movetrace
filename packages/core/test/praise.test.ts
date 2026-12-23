import { describe, expect, it } from 'vitest';
import { praiseFor, type SolvedPuzzle } from '../src';

const FORK = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
const forkLine = ['b5c7', 'e8d7', 'c7a8', 'd7d6'];
const solved = (over: Partial<SolvedPuzzle> = {}): SolvedPuzzle => ({
  fen: FORK,
  moves: forkLine.slice(0, 3),
  line: forkLine,
  playedUci: 'e1e2',
  winBefore: 75.4,
  winAfter: 40.2,
  usedHelp: false,
  ...over,
});

describe('praiseFor (D-171)', () => {
  it('names what was won, how, and what happened in the game', () => {
    expect(praiseFor(solved())).toEqual({
      title: 'You found the whole line!',
      did: 'You won a rook with a fork.',
      versusGame:
        'In the game you played Ke2, and your winning chance fell from 75% to 40%. This time you got it right.',
    });
  });

  it('is calmer after a hint or a second try', () => {
    const p = praiseFor(solved({ usedHelp: true }));
    expect(p.title).toBe('Solved, with some help');
    expect(p.versusGame).toContain('Now you know the better move.');
  });

  it('says checkmate', () => {
    const fen = '6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1';
    const p = praiseFor(solved({ fen, moves: ['a1a8'], line: ['a1a8'] }));
    expect(p).toMatchObject({ title: 'Checkmate!', did: 'Ra8# is checkmate.' });
  });

  it('claims no material for another good move, or for taking back', () => {
    const fen = '4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1';
    const take = { fen, moves: ['d1d5'], playedUci: 'e1e2' };
    const line = ['d1d5', 'e8e7'];
    expect(praiseFor(solved({ ...take, line })).did).toBe('You won a knight.');
    expect(praiseFor(solved({ ...take, line: ['e1f2'] })).did).toBe(
      'Rxd5 takes the undefended knight on d5.',
    );
    const previous = { uci: 'f6d5', captured: 'n' };
    expect(praiseFor(solved({ ...take, line, previous })).did).toBe('Rxd5 takes back on d5.');
  });

  it('a quiet move gets a fact, not a made-up win', () => {
    const p = praiseFor(solved({ moves: ['e1d1'], line: ['e1d1', 'e8d8'] }));
    expect(p.title).toBe('You found it!');
    expect(p.did).not.toContain('won');
  });
});
