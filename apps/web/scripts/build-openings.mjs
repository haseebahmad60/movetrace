/*
 * Builds src/data/opening-names.json: the name of every known opening position (decision D-101).
 *
 * Source: github.com/lichess-org/chess-openings (public domain, CC0). Download its a.tsv to
 * e.tsv into one folder, then run: node scripts/build-openings.mjs <folder>
 *
 * Each line of moves is replayed once here, so the browser only looks positions up.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Chess } from 'chess.js';

const folder = process.argv[2];
if (!folder) throw new Error('Usage: node scripts/build-openings.mjs <folder with a.tsv to e.tsv>');

const positions = {};
for (const file of ['a', 'b', 'c', 'd', 'e']) {
  const [, ...lines] = readFileSync(join(folder, `${file}.tsv`), 'utf8')
    .trim()
    .split('\n');
  for (const line of lines) {
    const [eco, name, pgn] = line.split('\t');
    const chess = new Chess();
    chess.loadPgn(pgn.trim());
    // The same key as positionKey() in packages/core: a FEN without its move counters.
    positions[chess.fen().split(' ').slice(0, 4).join(' ')] = `${eco} ${name.trim()}`;
  }
}
const out = new URL('../src/data/opening-names.json', import.meta.url);
writeFileSync(out, `${JSON.stringify(positions)}\n`);
console.log(`${Object.keys(positions).length} named positions`);
