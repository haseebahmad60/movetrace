import { describe, expect, it } from 'vitest';
import {
  costlyTactics,
  expectedScore,
  isPracticeAnswer,
  MAX_PRACTICE_DONE,
  notePractice,
  parsePractice,
  pickPractice,
  PRACTICE_GAP,
  practiceBands,
  practiceMoves,
  practiceStart,
  practiceTarget,
  practiceThemeOf,
  seededRng,
  WEAKNESSES,
  type PracticePuzzle,
  type PracticeState,
} from '../src';

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
/** Black plays Nd5; White mates with Qxf7. */
const LINE =
  'abc12,900,r1bqkb1r/pppp1ppp/5n2/4p2Q/2B1P3/2n5/PPPP1PPP/RNB1K1NR b KQkq - 3 4,c3d5 h5f7';

const puzzle = (id: string, rating: number): PracticePuzzle => ({
  id,
  rating,
  before: '',
  opening: '',
  fen: '',
  solution: ['a1a2'],
});
const state = (done: PracticeState['done'] = {}): PracticeState => ({
  rating: { rating: 1500, rd: 250, vol: 0.06, games: 0 },
  done,
});

describe('themes', () => {
  it('every weak spot has a theme that trains it', () => {
    for (const w of WEAKNESSES) expect(practiceThemeOf(w.filter), w.id).not.toBeNull();
  });

  it('matches filters to themes, and says so when none fits', () => {
    expect(practiceThemeOf({ motif: 'fork' })).toBe('fork');
    expect(practiceThemeOf({ phase: 'endgame', serious: true })).toBe('endgame');
    expect(practiceThemeOf({ timePressure: true })).toBe('quick');
    expect(practiceThemeOf({ kind: 'missed_win' })).toBe('winning');
    expect(practiceThemeOf({ theme: 'mateIn2' })).toBe('missed_mate');
    expect(practiceThemeOf({ theme: 'pin' })).toBe('pin');
    expect(practiceThemeOf({ theme: 'quietMove' })).toBeNull();
    // Lichess has one theme for both sides of a free piece (D-502).
    expect(practiceThemeOf({ motif: 'free_piece' })).toBe('hanging_piece');
    expect(practiceThemeOf({ theme: 'free_piece' })).toBe('hanging_piece');
    expect(practiceThemeOf({ gameId: 'x' })).toBeNull();
  });

  it('ranks tactics by what they cost, not by how often they happen', () => {
    const costly = costlyTactics([
      ...Array.from({ length: 4 }, () => ({ motifs: ['pin' as const], drop: 20 })),
      ...Array.from({ length: 3 }, () => ({ motifs: ['fork' as const], drop: 50 })),
      { motifs: [], drop: 90 },
      // Once is no pattern, however bad it was.
      { motifs: ['skewer'], drop: 100 },
    ]);
    expect(costly).toEqual([
      { theme: 'fork', mistakes: 3, lost: 1.5 },
      { theme: 'pin', mistakes: 4, lost: 0.8 },
    ]);
  });
});

describe('the puzzle files', () => {
  it('reads a line and leaves out damaged ones', () => {
    const list = parsePractice(`${LINE}\n\nbroken\nabc,900,not a fen,e2e4 e7e5\n`);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'abc12', rating: 900, opening: 'c3d5' });
    expect(list[0]!.fen).toContain(' w ');
    expect(practiceMoves(list[0]!)).toBe(1);
  });

  it('picks the bands around a rating', () => {
    expect(practiceBands(1210)).toEqual([1200, 1000]);
    expect(practiceBands(1390)).toEqual([1200, 1400]);
    expect(practiceBands(100)).toEqual([400, 800]);
    expect(practiceBands(3000)).toEqual([2400, 2200]);
  });
});

describe('answers', () => {
  // Two rooks: Ra8 and Rb8 both mate.
  const fen = '6k1/5ppp/8/8/8/8/8/RR4K1 w - - 0 1';
  it('takes the known answer and any checkmate', () => {
    expect(isPracticeAnswer(fen, 'a1a8', 'a1a8')).toBe(true);
    expect(isPracticeAnswer(fen, 'a1a8', 'b1b8')).toBe(true);
    expect(isPracticeAnswer(fen, 'a1a8', 'a1a7')).toBe(false);
    expect(isPracticeAnswer(fen, 'a1a8', 'a1h8')).toBe(false);
  });
});

describe('level', () => {
  it('starts from recent games, moved to the Lichess scale', () => {
    const at = (playerRating: number | null) => ({ playerRating, timeClass: 'rapid' as const });
    const start = practiceStart([at(1200), at(1180), at(null)]).rating;
    expect(start).toBeGreaterThan(1500);
    expect(start).toBeLessThan(1650);
    expect(practiceStart([]).rating).toBe(1500);
  });

  it('finds the real level within a few sets, from 400 points too high or too low', () => {
    const pool = Array.from({ length: 1500 }, (_, i) => puzzle(`p${i}`, 600 + i));
    for (const real of [1100, 1900]) {
      const rng = seededRng(7);
      const ends: number[] = [];
      for (let player = 0; player < 30; player++) {
        let s = state();
        for (let i = 0; i < 30; i++) {
          const target = practiceTarget(s.rating.rating, 'fork');
          const p = pickPractice(pool, s.done, target, false, NOW, rng)!;
          s = notePractice(s, p, rng() < expectedScore(real, p.rating), false, NOW);
        }
        ends.push(s.rating.rating);
      }
      const mean = ends.reduce((a, b) => a + b, 0) / ends.length;
      expect(Math.abs(mean - real), `real ${real}, found ${mean}`).toBeLessThan(80);
    }
  });

  it('only the first try at a puzzle counts', () => {
    const once = notePractice(state(), puzzle('a', 1500), false, false, NOW);
    expect(once.rating.rating).toBeLessThan(1500);
    const twice = notePractice(once, puzzle('a', 1500), true, false, NOW + DAY);
    expect(twice.rating).toEqual(once.rating);
    expect(twice.done.a).toEqual({ at: NOW + DAY, solved: true });
  });

  it('a solve with help is not a clean solve', () => {
    expect(notePractice(state(), puzzle('a', 1500), true, true, NOW).done.a!.solved).toBe(false);
  });

  it('keeps the newest tries when there are too many', () => {
    const done = Object.fromEntries(
      Array.from({ length: MAX_PRACTICE_DONE }, (_, i) => [`p${i}`, { at: i + 1, solved: true }]),
    );
    const next = notePractice(state(done), puzzle('new', 1500), true, false, NOW).done;
    expect(Object.keys(next)).toHaveLength(MAX_PRACTICE_DONE);
    expect(next.new).toBeDefined();
    expect(next.p0).toBeUndefined();
  });
});

describe('the next puzzle', () => {
  const pool = [puzzle('easy', 800), puzzle('near', 1410), puzzle('hard', 2300)];
  const rng = () => 0;
  const pick = (done: PracticeState['done'], again = false) =>
    pickPractice(pool, done, 1500 - PRACTICE_GAP, again, NOW, rng)?.id;

  it('is close to the level and was not tried before', () => {
    expect(pick({})).toBe('near');
    expect(pick({ near: { at: NOW, solved: true } })).toBe('easy');
  });

  it('can be a missed one, after a day of rest', () => {
    const missed = (at: number) => ({ hard: { at, solved: false } });
    expect(pick(missed(NOW - 2 * DAY), true)).toBe('hard');
    expect(pick(missed(NOW - 2 * DAY), false)).toBe('near');
    expect(pick(missed(NOW - DAY / 2), true)).toBe('near');
  });

  it('is nothing when all are solved', () => {
    const solved = { at: NOW - 9 * DAY, solved: true };
    expect(pick({ easy: solved, near: solved, hard: solved }, true)).toBeUndefined();
  });
});
