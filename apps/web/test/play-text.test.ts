import { describe, expect, it } from 'vitest';
import type { Comparison } from '@movetrace/core';
import { changeOf, playAnswer, signed } from '../src/components/play-text';

const compared = (
  recent: number,
  previous: number,
  over: Partial<Comparison> = {},
): Comparison => ({
  recent,
  previous,
  recentN: 20,
  previousN: 20,
  swing: 6,
  verdict: 'no clear change',
  ...over,
});

describe('playAnswer (D-391)', () => {
  it('says what happened when nothing changed clearly (D-049)', () => {
    const a = playAnswer(compared(81, 89), compared(0.6, 0.3), [
      { label: 'Opening accuracy', verdict: null },
    ]);
    expect(a).toEqual({
      better: '',
      worse: '',
      facts: 'Accuracy is down 8 points, and blunders are up 0.3 a game.',
    });
    expect(playAnswer(compared(80, 79), compared(0.5, 0.5), []).facts).toBe(
      'Accuracy is up 1 point, and blunders are the same.',
    );
  });

  it('names the clear changes, those of the two charts too', () => {
    const a = playAnswer(compared(90, 70, { verdict: 'better' }), compared(0.5, 0.5), [
      { label: 'Endgame accuracy', verdict: 'better' },
      { label: 'Fork', verdict: 'worse' },
      { label: 'Pin', verdict: null },
    ]);
    expect(a).toMatchObject({ better: 'accuracy, endgame accuracy', worse: 'fork' });
  });
});

it('shows a change that fits with the two numbers next to it', () => {
  // 0.1 + 0.2 is not 0.3 for a computer.
  expect(changeOf(0.3, 0.1)).toBe(0.2);
  expect([0.6, -3.8].map(signed)).toEqual(['+0.6', '−3.8']);
});
