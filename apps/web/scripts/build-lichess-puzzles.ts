// Builds public/lichess-puzzles/: the Lichess puzzles that come with the app, one file per
// theme and rating band (decision D-300).
//
// Source: https://database.lichess.org/#puzzles, about 6 million puzzles (CC0, public
// domain). The app takes PER_FILE of each kind, well tested and well liked ones:
//   zstd -dc lichess_db_puzzle.csv.zst | tsx build-lichess-puzzles.ts public/lichess-puzzles
// tsx is installed in apps/api: `pnpm --filter @movetrace/api exec tsx ../web/scripts/...`.
// The same source file always gives the same puzzles.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Chess } from 'chess.js';
import {
  PRACTICE_BANDS,
  PRACTICE_THEMES,
  parsePractice,
  playUci,
  practiceBand,
  type PracticeTheme,
} from '@movetrace/core';

const PER_FILE = 150;
/** Kept per kind while reading: more than needed, because rarer kinds may take some. */
const KEEP = PER_FILE * 20;
/** Lichess's own numbers: how sure its rating is, how players voted, how many tried it. */
const MAX_DEVIATION = 90;
const MIN_POPULARITY = 85;
const MIN_PLAYS = 300;
/** Longer puzzles than this many own moves are rare and tiring. */
const MAX_MOVES = 4;

/** Which of Lichess's tags belong to a theme. https://lichess.org/training/themes */
const MATCHES: Record<PracticeTheme, (tags: Set<string>) => boolean> = {
  hanging_piece: (t) => t.has('hangingPiece'),
  fork: (t) => t.has('fork'),
  missed_mate: (t) => t.has('mateIn1') || t.has('mateIn2') || t.has('mateIn3'),
  back_rank: (t) => t.has('backRankMate'),
  pin: (t) => t.has('pin'),
  skewer: (t) => t.has('skewer'),
  discovered_attack: (t) => t.has('discoveredAttack'),
  removing_the_defender: (t) => t.has('capturingDefender'),
  deflection: (t) => t.has('deflection'),
  opening: (t) => t.has('opening'),
  middlegame: (t) => t.has('middlegame'),
  endgame: (t) => t.has('endgame'),
  // Mates have a theme of their own; here the player has to keep a winning game winning.
  winning: (t) => t.has('crushing') && !t.has('mate') && !t.has('oneMove'),
  quick: (t) => t.has('oneMove') || t.has('short'),
};

interface Candidate {
  line: string;
  id: string;
  order: number;
}

/** A fixed shuffle (FNV-1a hash of the id): neither the oldest nor the best known first. */
function orderOf(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  // Mixed once more, because ids that differ only at the end would stay close together.
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return (h ^ (h >>> 13)) >>> 0;
}

async function* rows(): AsyncGenerator<string[]> {
  let rest = '';
  for await (const chunk of process.stdin.setEncoding('utf8')) {
    const lines = (rest + (chunk as string)).split('\n');
    rest = lines.pop()!;
    yield lines;
  }
}

const out = process.argv[2];
if (!out) throw new Error('Where to? tsx build-lichess-puzzles.ts <folder>');

/** The candidates of one file, and the order above which a puzzle can't get in any more. */
const found = new Map<string, { count: number; limit: number; list: Candidate[] }>();
let read = 0;

function consider(row: string) {
  const [id, fen, moves, rating, deviation, popularity, plays, tagText] = row.split(',');
  if (++read === 1 || !tagText) return;
  if (+deviation! > MAX_DEVIATION || +popularity! < MIN_POPULARITY || +plays! < MIN_PLAYS) return;
  if (moves!.split(' ').length > MAX_MOVES * 2) return;
  const tags = new Set(tagText.split(' '));
  const order = orderOf(id!);
  for (const theme of PRACTICE_THEMES) {
    if (!MATCHES[theme](tags)) continue;
    const key = `${theme}-${practiceBand(+rating!)}`;
    let kind = found.get(key);
    if (!kind) found.set(key, (kind = { count: 0, limit: Infinity, list: [] }));
    kind.count++;
    if (order >= kind.limit) continue;
    kind.list.push({ line: `${id},${rating},${fen},${moves}`, id: id!, order });
    if (kind.list.length < KEEP * 2) continue;
    kind.list.sort((a, b) => a.order - b.order).length = KEEP;
    kind.limit = kind.list.at(-1)!.order;
  }
}
for await (const lines of rows()) lines.forEach(consider);

/** The solution must be legal, or the puzzle would get stuck in the app. */
function playable(line: string): boolean {
  const p = parsePractice(line)[0];
  if (!p) return false;
  const chess = new Chess(p.fen);
  return p.solution.every((uci) => playUci(chess, uci));
}

mkdirSync(out, { recursive: true });
// Rare kinds choose first, and no puzzle is in two files.
const used = new Set<string>();
let written = 0;
for (const [key, { list }] of [...found].sort((a, b) => a[1].count - b[1].count)) {
  const picked: Candidate[] = [];
  for (const c of list.sort((a, b) => a.order - b.order)) {
    if (picked.length === PER_FILE) break;
    if (used.has(c.id) || !playable(c.line)) continue;
    picked.push(c);
    used.add(c.id);
  }
  written += picked.length;
  writeFileSync(join(out, `${key}.csv`), picked.map((c) => c.line).join('\n') + '\n');
}
console.log(`${read - 1} puzzles read, ${written} written`);
for (const theme of PRACTICE_THEMES)
  console.log(
    theme.padEnd(22),
    PRACTICE_BANDS.map((b) => found.get(`${theme}-${b}`)?.count ?? 0).join(' '),
  );
