import { describe, expect, it } from 'vitest';
import type { GameFacts, MoveFact } from '../src/game-facts';
import type { Motif } from '../src/motifs';
import { playChanges, type PlayPartId } from '../src/play-changes';
import { seededRng } from '../src/random';

const move = (over: Partial<MoveFact>): MoveFact => ({
  mine: true,
  phase: 'middlegame',
  piece: 'pawn',
  accuracy: 90,
  error: false,
  serious: false,
  kind: null,
  drop: 0,
  hadMate: false,
  motifs: [],
  tookChance: null,
  gotAway: null,
  winBefore: 50,
  material: 0,
  queens: true,
  clockBefore: 300,
  clock: 295,
  clockShare: 50,
  spent: 5,
  ...over,
});

const game = (i: number, moves: MoveFact[], over: Partial<GameFacts> = {}): GameFacts => ({
  id: `g${i}`,
  playedAt: i * 86_400_000,
  timeClass: 'rapid',
  depth: 14,
  color: 'white',
  result: 'win',
  playerRating: 1500,
  opponentRating: 1500,
  ending: 'checkmate',
  castling: 'kingside',
  opponentCastling: 'none',
  opening: null,
  iWasWinning: false,
  theyWereWinning: false,
  moves,
  tagged: false,
  ...over,
});

const times = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
const noTactics = () => [];
const part = (r: ReturnType<typeof playChanges>, id: PlayPartId) =>
  r.parts.find((p) => p.id === id);

/** Forty games with middlegame and endgame moves. The endgame gets better halfway. */
const improved = times(40, (i) =>
  game(i, [
    ...times(10, (k) => move({ accuracy: 85 + ((i + k) % 7) })),
    ...times(8, (k) =>
      move({ phase: 'endgame', accuracy: (i < 20 ? 70 : 88) + ((i * 3 + k) % 9) }),
    ),
    // The opponent's moves don't count.
    move({ mine: false, phase: 'endgame', accuracy: 0, error: true }),
  ]),
);

describe('playChanges', () => {
  it('names the part that got better, and only that one', () => {
    const r = playChanges([...improved].reverse(), noTactics, 20);
    expect(r.window).toBe(20);
    expect(part(r, 'endgame')).toMatchObject({ verdict: 'better', small: false });
    expect(part(r, 'endgame')!.now - part(r, 'endgame')!.before).toBeCloseTo(18, 0);
    expect(part(r, 'middlegame')!.verdict).toBeNull();
    // No opening moves on either side: no row.
    expect(part(r, 'opening')).toBeUndefined();
  });

  it('knows that fewer errors are better', () => {
    const games = times(40, (i) =>
      game(
        i,
        times(20, (k) => move({ error: i < 20 && k % 5 === i % 5 })),
      ),
    );
    expect(part(playChanges(games, noTactics, 20), 'errors')).toMatchObject({
      now: 0,
      before: 20,
      verdict: 'better',
    });
  });

  it('counts moves with under a minute left on their own, but not in bullet', () => {
    const moves = (i: number) => [
      ...times(20, () => move({})),
      ...times(5, () => move({ clockBefore: 30, error: i >= 20 })),
    ];
    const games = times(40, (i) => game(i, moves(i)));
    expect(part(playChanges(games, noTactics, 20), 'lowTime')).toMatchObject({
      now: 100,
      before: 0,
      verdict: 'worse',
    });
    const bullet = games.map((g) => ({ ...g, timeClass: 'bullet' as const }));
    expect(part(playChanges(bullet, noTactics, 20), 'lowTime')).toBeUndefined();
  });

  it('does not judge a part with few moves', () => {
    // An endgame in 3 games of each side, however bad.
    const games = times(40, (i) =>
      game(i, [
        ...times(10, () => move({})),
        ...(i % 7 === 0
          ? times(20, () => move({ phase: 'endgame', accuracy: i < 20 ? 5 : 95 }))
          : []),
      ]),
    );
    expect(part(playChanges(games, noTactics, 20), 'endgame')).toMatchObject({
      small: true,
      verdict: null,
    });
  });

  it('counts tactics per 20 games, and skips the rare ones', () => {
    const motifs = (id: string): Motif[] => {
      const i = Number(id.slice(1));
      return [...(i < 20 ? (['fork'] as const) : []), ...(i === 3 ? (['pin'] as const) : [])];
    };
    const r = playChanges(improved, motifs, 20);
    expect(r.tactics).toHaveLength(1);
    expect(r.tactics[0]).toMatchObject({ id: 'fork', now: 0, before: 20, verdict: 'better' });
  });

  it('compares nothing below 20 games', () => {
    expect(playChanges(improved.slice(0, 19), noTactics, null)).toEqual({
      window: 0,
      parts: [],
      tactics: [],
    });
    expect(playChanges(improved.slice(0, 31), noTactics, null).window).toBe(15);
  });

  it('is rarely fooled by a player who did not change', () => {
    const random = seededRng(11);
    let clear = 0;
    let rows = 0;
    for (let run = 0; run < 60; run++) {
      const games = times(100, (i) => {
        // A good or a bad day moves all moves of a game together.
        const day = random() * 10;
        return game(
          i,
          times(30, (k) =>
            move({
              phase: k < 10 ? 'opening' : k < 20 ? 'middlegame' : 'endgame',
              accuracy: 80 + day + random() * 10,
              error: random() < 0.03 + day / 200,
            }),
          ),
        );
      });
      const r = playChanges(games, () => (random() < 0.3 ? ['fork'] : []), 50);
      for (const x of [...r.parts, ...r.tactics]) {
        rows++;
        if (x.verdict) clear++;
      }
    }
    expect(rows).toBeGreaterThan(250);
    expect(clear / rows).toBeLessThan(0.03);
  });
});
