import { describe, expect, it } from 'vitest';
import { isSlip, type Spot, type SpotVisit } from '@movetrace/core';
import { statusSentence } from '../src/components/dejavu/text';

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
