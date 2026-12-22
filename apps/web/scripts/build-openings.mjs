// Builds src/data/opening-names.json: the name of every known opening position.
//
// Source: https://github.com/lichess-org/chess-openings (CC0, public domain), five TSV
// files of "eco, name, pgn". Each line is replayed and its last position becomes a key in
// the same form as core's positionKey: board, side to move, castling rights and en passant
// square, without move counters. Run again only to pick up new names:
//
//   pnpm --filter @movetrace/web exec node scripts/build-openings.mjs
import { writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { positionKey } from '../../../packages/core/src/position-key.ts';

const BASE = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master';
const names = {};
for (const file of ['a', 'b', 'c', 'd', 'e']) {
  const res = await fetch(`${BASE}/${file}.tsv`);
  if (!res.ok) throw new Error(`${file}.tsv: HTTP ${res.status}`);
  const rows = (await res.text()).trim().split('\n').slice(1);
  for (const row of rows) {
    const [eco, name, pgn] = row.split('\t');
    const chess = new Chess();
    chess.loadPgn(pgn);
    // The first (shortest) line that reaches a position names it.
    names[positionKey(chess.fen())] ??= `${eco} ${name}`;
  }
}
writeFileSync(
  new URL('../src/data/opening-names.json', import.meta.url),
  JSON.stringify(names, null, 0) + '\n',
);
console.log(`${Object.keys(names).length} positions`);
