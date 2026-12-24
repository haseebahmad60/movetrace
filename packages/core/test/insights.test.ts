import { describe, expect, it } from 'vitest';
import type { GameFacts, MoveFact } from '../src/game-facts';
import {
  comparedGames,
  COMPARED_GAMES,
  compareWeaknesses,
  mistakeInsights,
  reliabilityOf,
  WEAKNESSES,
  weaknessTrend,
  type WeaknessId,
} from '../src/insights';
import type { Mistake } from '../src/mistakes';

function mistake(over: Partial<Mistake>): Mistake {
  return {
    gameId: 'g',
    ply: 20,
    fenBefore: '',
    playedSan: 'e4',
    playedUci: 'e2e4',
    bestUci: 'd2d4',
    kind: 'mistake',
    winBefore: 50,
    winAfter: 25,
    drop: 25,
    phase: 'middlegame',
    clockSeconds: null,
    positionKey: '',
    structureKey: '',
    motifs: [],
    ...over,
  };
}

/** `n` moves of one side, of which the first `errors` are serious errors of 40 points. */
function moves(
  n: number,
  errors: number,
  over: Partial<MoveFact> = {},
  onError: Partial<MoveFact> = {},
): MoveFact[] {
  return Array.from({ length: n }, (_, i) => ({
    mine: true,
    phase: 'middlegame' as const,
    piece: 'pawn' as const,
    accuracy: 90,
    error: i < errors,
    serious: i < errors,
    kind: i < errors ? ('blunder' as const) : null,
    drop: i < errors ? 40 : 0,
    hadMate: false,
    motifs: [],
    tookChance: null,
    gotAway: null,
    winBefore: 50,
    material: 0,
    queens: true,
    clockBefore: 300,
    clock: 300,
    clockShare: null,
    spent: null,
    ...over,
    ...(i < errors ? onError : {}),
  }));
}

/** Twenty games with the same moves, against an opponent of the same rating. */
function games(list: MoveFact[], over: Partial<GameFacts> = {}, count = 20): GameFacts[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `g${i}`,
    playedAt: i,
    timeClass: 'rapid',
    depth: 12,
    color: 'white',
    result: 'win',
    playerRating: 1500,
    opponentRating: 1500,
    ending: null,
    castling: 'none',
    opponentCastling: 'none',
    opening: null,
    iWasWinning: false,
    theyWereWinning: false,
    moves: list,
    tagged: true,
    ...over,
  }));
}

const both = (n: number, mine: number, theirs: number, over: Partial<MoveFact>, hit = {}) => [
  ...moves(n, mine, over, hit),
  ...moves(n, theirs, { ...over, mine: false }, hit),
];
const row = (facts: GameFacts[], id: WeaknessId) =>
  compareWeaknesses(facts).find((r) => r.id === id);

describe('tactics against the opponents (D-250)', () => {
  const hanging = { motifs: ['hanging_piece'] as const };
  const list = Array.from({ length: 6 }, () => mistake({ motifs: ['hanging_piece'] }));

  it('names a tactic the player falls for more often than their opponents', () => {
    const facts = games(both(20, 2, 1, {}, hanging));
    // Both rates, the counts behind them, and what the gap costs: 2 errors of 0.4 points a
    // game, half of them beyond the opponents' rate, over 20 games.
    expect(row(facts, 'motif:hanging_piece')).toMatchObject({
      you: 10,
      them: 5,
      yours: 40,
      theirs: 20,
      games: 20,
      verdict: 'worse',
      extraCost: 8,
    });
    expect(mistakeInsights(list, facts).find((i) => i.id === 'motif:hanging_piece')).toMatchObject({
      title: 'Stop leaving pieces hanging',
      text: 'You leave a piece hanging 10.0 times in 100 moves. Your opponents do it 5.0 times.',
      filter: { motif: 'hanging_piece' },
      count: 6,
    });
  });

  it('does not call it a weak spot when the opponents do it as often or more', () => {
    expect(mistakeInsights(list, games(both(20, 1, 1, {}, hanging)))).toEqual([]);
    const facts = games(both(20, 1, 2, {}, hanging));
    expect(row(facts, 'motif:hanging_piece')).toMatchObject({ verdict: 'better', extraCost: 0 });
    expect(mistakeInsights(list, facts)).toEqual([]);
  });

  it('leaves out games whose tactics are not named yet', () => {
    const facts = games(both(20, 2, 1, {}, hanging), { tagged: false });
    expect(row(facts, 'motif:hanging_piece')).toBeUndefined();
    expect(row(facts, 'phase:middlegame')?.verdict).toBe('worse');
  });

  it('does not judge a gap that swings from game to game', () => {
    // The player hangs 5 pieces in one game and none in the others: one bad day.
    const facts = [
      ...games(both(20, 5, 0, {}, hanging), {}, 1),
      ...games(both(20, 0, 0, {}), {}, 19),
    ];
    expect(row(facts, 'motif:hanging_piece')).toMatchObject({ you: 1.3, them: 0, verdict: null });
  });

  it('counts a missed mate only where there was a mate', () => {
    const facts = games([
      ...moves(20, 0),
      ...moves(2, 1, { hadMate: true }, { motifs: ['missed_mate'] }),
      ...moves(20, 0, { mine: false }),
      ...moves(2, 0, { hadMate: true, mine: false }),
    ]);
    expect(row(facts, 'motif:missed_mate')).toMatchObject({ you: 50, them: 0, unit: '%' });
  });

  it('puts the weak spot that costs the most extra points first', () => {
    const facts = games([
      ...both(20, 2, 1, {}, { ...hanging, drop: 25 }),
      ...both(20, 2, 1, { phase: 'endgame' }, { motifs: ['pin'], drop: 80 }),
    ]);
    const ids = mistakeInsights(
      [...list, ...Array.from({ length: 5 }, () => mistake({ motifs: ['pin'] }))],
      facts,
    ).map((i) => i.id);
    expect(ids).toEqual(['motif:pin', 'motif:hanging_piece']);
  });
});

describe('weak phases against the opponents (D-191)', () => {
  const list = Array.from({ length: 20 }, () => mistake({ kind: 'blunder', phase: 'endgame' }));
  const endgame = (mine: number, theirs: number) => both(20, mine, theirs, { phase: 'endgame' });

  it('names a phase where the player errs more than their opponents', () => {
    const [i] = mistakeInsights(list, games(endgame(2, 1)));
    expect(i).toMatchObject({
      id: 'phase:endgame',
      text: 'In the endgame you make 10.0 blunders and missed wins in 100 moves. Your opponents make 5.0.',
      filter: { phase: 'endgame', serious: true },
      practiceLabel: 'Practice endgame errors',
      count: 20,
    });
  });

  it('says nothing when the opponents err as often or more', () => {
    expect(mistakeInsights(list, games(endgame(1, 1)))).toEqual([]);
    expect(mistakeInsights(list, games(endgame(1, 2)))).toEqual([]);
  });

  it('says nothing without games to compare with, or against much stronger opponents', () => {
    expect(mistakeInsights(list, [])).toEqual([]);
    expect(mistakeInsights(list, games(endgame(2, 1), { opponentRating: 1900 }))).toEqual([]);
    expect(compareWeaknesses(games(endgame(2, 1), {}, 19))).toEqual([]);
  });

  it('needs enough moves on both sides', () => {
    const short = games([...both(2, 1, 0, { phase: 'endgame' }), ...both(20, 0, 0, {})]);
    expect(row(short, 'phase:endgame')).toMatchObject({ small: true, verdict: null });
  });

  it('needs a few mistakes to practice', () => {
    expect(mistakeInsights(list.slice(0, 2), games(endgame(2, 1)))).toEqual([]);
  });
});

describe('time pressure and winning positions', () => {
  it('compares moves under a minute with the opponents under a minute', () => {
    const facts = games([...both(20, 0, 0, {}), ...both(10, 2, 1, { clockBefore: 20 })]);
    expect(row(facts, 'time')).toMatchObject({ you: 20, them: 10, verdict: 'worse' });
  });

  it('says nothing about one-minute games, where every move is under a minute', () => {
    expect(row(games(both(30, 5, 1, { clockBefore: 20 })), 'time')).toBeUndefined();
  });

  it('counts the winning positions that were not won', () => {
    const won = games(both(20, 0, 0, {}), { iWasWinning: true, result: 'win' }, 10);
    const lost = games(
      both(20, 0, 0, {}),
      { iWasWinning: true, theyWereWinning: true, result: 'loss' },
      10,
    );
    expect(row([...won, ...lost], 'wins')).toMatchObject({ you: 50, them: 0, unit: '%' });
  });
});

describe('which games count', () => {
  it('takes the newest games against equal opponents', () => {
    const many = games([], {}, COMPARED_GAMES + 50);
    const out = comparedGames([...many, ...games([], { opponentRating: 1700, playedAt: 9_999 })]);
    expect(out).toHaveLength(COMPARED_GAMES);
    expect(out[0]!.playedAt).toBe(COMPARED_GAMES + 49);
  });

  it('gives every weakness its own id and a way to practice it', () => {
    expect(new Set(WEAKNESSES.map((w) => w.id)).size).toBe(WEAKNESSES.length);
    for (const w of WEAKNESSES) expect(Object.keys(w.filter).length).toBeGreaterThan(0);
  });

  it('says how much evidence there is', () => {
    expect([5, 6, 15].map(reliabilityOf)).toEqual(['low', 'medium', 'high']);
  });
});

describe('weaknessTrend (D-253)', () => {
  const at = (from: number, count: number, errors: number) =>
    games(moves(20, errors, {}, { motifs: ['fork'] }), {}, count).map((g, i) => ({
      ...g,
      id: `t${from + i}`,
      playedAt: from + i,
    }));

  it('compares the rate before and after a moment', () => {
    const t = weaknessTrend([...at(0, 15, 2), ...at(100, 15, 1)], 'motif:fork', 50);
    expect(t).toMatchObject({
      before: { rate: 10, games: 15 },
      after: { rate: 5, games: 15 },
      verdict: 'better',
    });
    expect(weaknessTrend([...at(0, 15, 1), ...at(100, 15, 2)], 'motif:fork', 50).verdict).toBe(
      'worse',
    );
  });

  it('compares one time control only, the one with the most games on both sides (D-441)', () => {
    // Nothing changed in rapid. The bullet games that came later have more errors.
    const bullet = at(200, 30, 6).map((g) => ({ ...g, timeClass: 'bullet' as const }));
    const t = weaknessTrend([...at(0, 15, 1), ...at(100, 15, 1), ...bullet], 'motif:fork', 50);
    expect(t).toMatchObject({
      timeClass: 'rapid',
      before: { rate: 5, games: 15 },
      after: { rate: 5, games: 15 },
      verdict: null,
    });
  });

  it('gives no verdict on few games, and no rate for an empty side', () => {
    expect(weaknessTrend([...at(0, 15, 2), ...at(100, 9, 0)], 'motif:fork', 50).verdict).toBeNull();
    expect(weaknessTrend(at(0, 15, 2), 'motif:fork', 50)).toMatchObject({ after: null });
  });
});
