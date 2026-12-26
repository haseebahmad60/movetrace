import { describe, expect, it } from 'vitest';
import { isSlip, type Spot, type SpotVisit } from '@movetrace/core';
import { resultsNote, statusSentence } from '../src/components/dejavu/text';

const visit = (san: string, drop: number | null) =>
  ({ san, drop, slip: isSlip(drop), playedAt: new Date(2026, 11, 12).getTime() }) as SpotVisit;
const open = (...visits: SpotVisit[]) => ({ status: 'open', visits, streak: 0 }) as unknown as Spot;

describe('what the last games in a position say', () => {
  it('names the move that went wrong the last time, and says if it was not the first time', () => {
    expect(statusSentence(open(visit('Bg4', 12), visit('Nf6', 14)))).toMatch(
      /^You last went wrong here on .*12.*, with Nf6\.$/,
    );
    expect(statusSentence(open(visit('Bg4', 12), visit('Bg4', 14), visit('Nf6', null)))).toMatch(
      /^You made the same mistake again on .*12.*, with Bg4\.$/,
    );
  });

  it('says how many games Stockfish has checked when it is not all of them', () => {
    const solid = (games: number, analyzed: number) =>
      statusSentence({ status: 'solid', games, analyzed } as Spot);
    expect(solid(5, 5)).toBe('You played it right in all 5 games.');
    expect(solid(5, 3)).toBe('You played it right in all 3 games Stockfish has checked.');
  });
});

describe('the cost next to your own results (D-534)', () => {
  const move = (san: string, games: number, scorePct: number) => ({ san, games, scorePct });
  const note = (moves: ReturnType<typeof move>[], better?: string) =>
    resultsNote({ habit: { san: 'Nf3' }, moves } as unknown as Spot, better);

  it('says it when the usual move scores as well as the better one', () => {
    expect(note([move('Nf3', 91, 63), move('exd5', 74, 59)], 'exd5')).toBe(
      "Your results don't show it so far: you score 63% with Nf3 and 59% with exd5.",
    );
    expect(note([move('Nf3', 20, 60), move('exd5', 20, 60)], 'exd5')).not.toBeNull();
  });

  it('says nothing when the results agree with Stockfish, or are too few', () => {
    expect(note([move('Nf3', 91, 55), move('exd5', 74, 59)], 'exd5')).toBeNull();
    expect(note([move('Nf3', 91, 63), move('exd5', 19, 59)], 'exd5')).toBeNull();
    // The better move was never played, or Stockfish has none to offer.
    expect(note([move('Nf3', 91, 63)], 'exd5')).toBeNull();
    expect(note([move('Nf3', 91, 63)])).toBeNull();
  });
});
