import { describe, expect, it } from 'vitest';
import { redact, ReportLimit } from '../src';

describe('redact (D-200)', () => {
  it('removes the values of a failed query and keeps the query', () => {
    const out = redact(
      'Failed query: select "id" from "users" where "email" = $1\nparams: anna@example.com,1',
    );
    expect(out).toBe('Failed query: select "id" from "users" where "email" = $1');
  });

  it.each([
    ['HTTP 500 for https://api.chess.com/pub/player/magnus/games/2026/12', 'HTTP 500 for [link]'],
    ['Mail anna.b+x@mail.example.com failed', 'Mail [email] failed'],
    [
      'Not a valid FEN board: rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1 here',
      'Not a valid FEN board: [position] here',
    ],
    ['Invalid move: {"from":"e2","to":"e5"}', 'Invalid move: [removed]'],
    ['Invalid move in PGN: Nf3', 'Invalid move in PGN: [removed]'],
    ['No game chesscom:1234', 'No game [game]'],
    ['Key 170123456789 exists', 'Key [number] exists'],
    ['Unexpected token "magnus" in answer', 'Unexpected token [text] in answer'],
    ['Loaded Magnus, not magnus2', 'Loaded [player], not magnus2'],
  ])('cleans %s', (text, clean) => {
    expect(redact(text, ['magnus'])).toBe(clean);
  });

  it('keeps what helps to find a bug', () => {
    for (const m of [
      "Cannot read properties of undefined (reading 'moves')",
      'column "kind" of relation "puzzle_attempts" already exists',
    ])
      expect(redact(m)).toBe(m);
    expect(
      redact('Failed to fetch dynamically imported module: https://a.dev/assets/ImportPage-x1.js'),
    ).toBe('Failed to fetch dynamically imported module: /assets/ImportPage-x1.js');
  });

  it('keeps messages short', () => {
    expect(redact('x '.repeat(1000)).length).toBeLessThan(310);
  });
});

describe('ReportLimit', () => {
  it('counts the same report once, and stops at the maximum until time passes', () => {
    const limit = new ReportLimit(2, 1000);
    expect(limit.allow('a', 0)).toBe(true);
    expect(limit.allow('a', 10)).toBe(false);
    expect(limit.allow('b', 10)).toBe(true);
    expect(limit.allow('c', 20)).toBe(false);
    expect(limit.allow('c', 1000)).toBe(true);
  });
});
