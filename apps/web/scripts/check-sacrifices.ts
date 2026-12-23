// Does the app punish sound sacrifices? (decision D-275) A quick engine check could see the
// lost piece and miss the point. Each case is a Lichess puzzle (CC0) with the theme
// "sacrifice": its first move is known to be the best one.
//
//   curl -r 0-12000000 https://database.lichess.org/lichess_db_puzzle.csv.zst -o puzzles.zst
//   tsx check-sacrifices.ts puzzles.zst [how many, default 300]
//
// tsx is installed in apps/api: `pnpm --filter @movetrace/api exec tsx ../web/scripts/...`.
// A part of the file is enough. Takes about a minute for 300 on 4 cores.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { cpus } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { zstdDecompressSync } from 'node:zlib';
import { Chess } from 'chess.js';
import {
  INACCURACY_DROP,
  MISTAKE_DROP,
  parseBestMove,
  parseInfoAnyLine,
  sideToMove,
  toWhiteView,
  winFor,
  type Eval,
} from '@movetrace/core';

const [file, count = '300'] = process.argv.slice(2);
if (!file) throw new Error('Give the puzzle file, see the top of this script.');

interface Case {
  id: string;
  rating: number;
  fen: string;
  move: string;
}

/**
 * Lichess packs the file in independent frames, each after a 12-byte header that ends with
 * the frame's size. So every whole frame of a cut-off file can be read.
 */
function* readRows(): Generator<string> {
  const data = readFileSync(file!);
  for (let at = 0; at + 12 <= data.length;) {
    const end = at + 12 + data.readUInt32LE(at + 8);
    if (end > data.length) return;
    // A row can be cut in two between frames. Such a half is skipped below.
    yield* zstdDecompressSync(data.subarray(at + 12, end))
      .toString()
      .split('\n');
    at = end;
  }
}

function readCases(limit: number): Case[] {
  const out: Case[] = [];
  for (const line of readRows()) {
    const [id, start, moves, rating, , , , themes, url] = line.split(',');
    if (!url || !themes?.split(' ').includes('sacrifice')) continue;
    const [before, move] = moves!.split(' ');
    out.push({ id: id!, rating: Number(rating), fen: after(start!, before!), move: move! });
    if (out.length === limit) break;
  }
  return out;
}

function after(fen: string, uci: string): string {
  const chess = new Chess(fen);
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return chess.fen();
}

function startEngine() {
  const bin = join(
    dirname(createRequire(import.meta.url).resolve('stockfish/package.json')),
    'bin',
  );
  const child = spawn(process.execPath, [join(bin, 'stockfish-19-lite-single.js')], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  let onLine: (line: string) => void = () => {};
  createInterface({ input: child.stdout }).on('line', (l) => onLine(l));
  const send = (s: string) => child.stdin.write(`${s}\n`);
  send('uci');
  send('setoption name Hash value 16');
  return {
    stop: () => child.kill(),
    search: (fen: string) =>
      new Promise<{ eval: Eval; best: string | null }>((resolve) => {
        let last: Eval = { cp: 0 };
        onLine = (line) => {
          const info = parseInfoAnyLine(line);
          if (info) last = info.score;
          const best = parseBestMove(line);
          if (best !== undefined) resolve({ eval: toWhiteView(last, fen), best });
        };
        send('ucinewgame');
        send(`position fen ${fen}`);
        send('go depth 14');
      }),
  };
}

const cases = readCases(Number(count));
const todo = [...cases];
const results: (Case & { drop: number; same: boolean })[] = [];
await Promise.all(
  Array.from({ length: Math.max(1, cpus().length - 1) }, async () => {
    const engine = startEngine();
    for (let c = todo.shift(); c; c = todo.shift()) {
      const mover = sideToMove(c.fen);
      const before = await engine.search(c.fen);
      const played = await engine.search(after(c.fen, c.move));
      const drop = winFor(before.eval, mover) - winFor(played.eval, mover);
      results.push({ ...c, drop, same: before.best === c.move });
    }
    engine.stop();
  }),
);

// As in the app: the engine's own choice is never an error.
const lost = (points: number) => results.filter((r) => !r.same && r.drop >= points);
console.log(`${results.length} sacrifices`);
console.log(`the app's engine plays the same move: ${results.filter((r) => r.same).length}`);
console.log(`called a mistake (${MISTAKE_DROP}+ points): ${lost(MISTAKE_DROP).length}`);
console.log(`called an inaccuracy or worse: ${lost(INACCURACY_DROP).length}`);
for (const r of lost(INACCURACY_DROP))
  console.log(`  ${r.id} (${r.rating}) ${r.move} ${r.drop.toFixed(1)} ${r.fen}`);
