import { describe, expect, it } from 'vitest';
import {
  explorerUrl,
  parseReference,
  ratingGroupsNear,
  scoreFor,
  shortCount,
  speedsFor,
} from '../src';

/** Shortened from the example in Lichess's API docs. */
const ANSWER = {
  white: 60,
  draws: 10,
  black: 30,
  opening: { eco: 'D10', name: 'Slav Defense' },
  moves: [
    { uci: 'c6d5', san: 'cxd5', averageRating: 1806, white: 50, draws: 10, black: 20 },
    { uci: 'g8f6', san: 'Nf6', averageRating: 1973, white: 10, draws: 0, black: 10 },
  ],
  topGames: [
    {
      uci: 'c6d5',
      id: 'kN6d9l2i',
      winner: 'black',
      black: { name: 'Anand, V.', rating: 2785 },
      white: { name: 'Carlsen, M.', rating: 2881 },
      year: 2014,
    },
  ],
};

describe('explorerUrl', () => {
  it('asks for players of a level, or for masters without one', () => {
    expect(
      explorerUrl({
        db: 'lichess',
        play: ['e2e4', 'e7e5'],
        ratings: [1400, 1600],
        speeds: ['blitz'],
      }),
    ).toBe(
      'https://explorer.lichess.org/lichess?play=e2e4,e7e5&variant=standard&speeds=blitz&ratings=1400,1600&recentGames=0&topGames=4',
    );
    expect(explorerUrl({ db: 'masters', play: [] })).toBe(
      'https://explorer.lichess.org/masters?play=&topGames=4',
    );
  });

  it('picks rating groups from the rating up, and speeds from the time control', () => {
    expect(ratingGroupsNear(1200)).toEqual([1200, 1400]);
    expect(ratingGroupsNear(700)).toEqual([0, 1000]);
    expect(ratingGroupsNear(2900)).toEqual([2500]);
    expect(ratingGroupsNear(null)).toEqual([1400, 1600]);
    expect(speedsFor('rapid')).toEqual(['rapid', 'classical']);
  });
});

describe('parseReference', () => {
  it('adds games and shares, and links the top games', () => {
    const p = parseReference(ANSWER);
    expect(p).toMatchObject({ games: 100, opening: 'Slav Defense' });
    expect(p.moves[0]).toMatchObject({ san: 'cxd5', games: 80, sharePct: 80 });
    expect(scoreFor(p.moves[0]!, 'white')).toBe(69);
    expect(scoreFor(p.moves[0]!, 'black')).toBe(31);
    expect(p.topGames).toEqual([
      {
        url: 'https://lichess.org/kN6d9l2i',
        white: 'Carlsen, M. (2881)',
        black: 'Anand, V. (2785)',
        winner: 'black',
        year: 2014,
      },
    ]);
  });

  it('survives missing parts and refuses something else entirely', () => {
    expect(parseReference({ moves: [null, { san: 'e4' }] })).toMatchObject({
      games: 0,
      moves: [],
      topGames: [],
      opening: null,
    });
    expect(parseReference({ moves: [], topGames: [{ id: '"><x' }] }).topGames).toEqual([]);
    expect(() => parseReference('no')).toThrow();
  });
});

it('shortens big numbers', () => {
  expect([812, 34_400, 1_240_000, 2_500_000_000].map(shortCount)).toEqual([
    '812',
    '34k',
    '1.2M',
    '2.5B',
  ]);
});
