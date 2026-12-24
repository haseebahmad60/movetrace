import { describe, expect, it } from 'vitest';
import type { Spot, SpotVisit } from '@movetrace/core';
import { statusSentence } from '../src/components/dejavu/text';

const visit = (san: string, drop: number | null, neutral = false) =>
  ({ san, drop, neutral, playedAt: new Date(2026, 11, 12).getTime() }) as SpotVisit;
const open = (...visits: SpotVisit[]) => ({ status: 'open', visits, streak: 0 }) as unknown as Spot;

describe('what the last games in a position say', () => {
  it('names the move that went wrong the last time', () => {
    expect(statusSentence(open(visit('Bg4', 12), visit('Nf6', 14)))).toBe(
      'The last time you were here you went wrong with Nf6.',
    );
    expect(statusSentence(open(visit('Bg4', 12), visit('Bg4', 14), visit('Nf6', null)))).toBe(
      'Same mistake again: you played Bg4 the last time too.',
    );
  });

  it('does not blame a later game in which the usual move was harmless', () => {
    const said = statusSentence(open(visit('Bg4', 12), visit('Nf6', 0, true)));
    expect(said).toMatch(/^You last went wrong here on .*12.*, with Bg4\.$/);
  });
});
