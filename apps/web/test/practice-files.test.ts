import { Chess } from 'chess.js';
import { expect, it } from 'vitest';
import { parsePractice, playUci, PRACTICE_BANDS, PRACTICE_THEMES } from '@movetrace/core';

const files = import.meta.glob<string>('../public/lichess-puzzles/*.csv', {
  query: '?raw',
  import: 'default',
  eager: true,
});

it('has a puzzle file for every theme and level, and no puzzle twice', () => {
  const wanted = PRACTICE_THEMES.flatMap((t) =>
    PRACTICE_BANDS.map((b) => `../public/lichess-puzzles/${t}-${b}.csv`),
  );
  expect(Object.keys(files).sort()).toEqual([...wanted].sort());
  const ids = Object.values(files).flatMap((text) =>
    text
      .trim()
      .split('\n')
      .map((row) => row.split(',')[0]),
  );
  expect(ids.length).toBeGreaterThan(20_000);
  expect(new Set(ids).size).toBe(ids.length);
});

it('the first puzzles of each file fit its level and can be played to the end', () => {
  for (const [name, text] of Object.entries(files)) {
    const low = Number(name.match(/-(\d+)\.csv$/)![1]);
    const high = PRACTICE_BANDS.find((b) => b > low) ?? Infinity;
    const puzzles = parsePractice(text.split('\n').slice(0, 3).join('\n'));
    expect(puzzles).toHaveLength(3);
    for (const p of puzzles) {
      expect(p.rating >= low && p.rating < high, `${name} ${p.id}`).toBe(true);
      const chess = new Chess(p.fen);
      for (const uci of p.solution) expect(playUci(chess, uci), `${p.id} ${uci}`).not.toBeNull();
    }
  }
});
