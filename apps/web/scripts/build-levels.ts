// Builds src/data/lichess-levels.json: how Lichess players of each rating band play, for
// the Tutor view (decision D-151).
//
// Source: https://database.lichess.org, monthly files of all rated games (CC0, public
// domain). Only a small random sample is used. The evaluations inside those files are
// ignored: they come from another engine setup, and only games somebody chose to analyze
// have them. Instead every sampled game is analyzed here with the same Stockfish file, the
// same scan (`scanGame`) and the same rules (`gameFacts`) as the app uses. The numbers of
// Dec 23, 2026 are from before D-524, when every position was searched to depth 14.
//
// Three steps, because the second one takes hours:
//   zstd -dc <month>.pgn.zst | tsx build-levels.ts pick games.json 60
//   tsx build-levels.ts analyze games.json out.jsonl [part] [parts]
//   tsx build-levels.ts average src/data/lichess-levels.json "<source>" out*.jsonl
// tsx is installed in apps/api: `pnpm --filter @movetrace/api exec tsx ../web/scripts/...`.
// `analyze` continues where it stopped, and several can run side by side (part 0 of 4...).
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { Chess } from 'chess.js';
import {
  gameFacts,
  parseBestMove,
  parseInfoAnyLine,
  PEER_RATING_GAP,
  PEER_ROWS,
  pgnSans,
  positionKey,
  ratioWithError,
  scanGame,
  toWhiteView,
  type Game,
  type GameFacts,
  type LevelBand,
  type Part,
  type PositionAnalysis,
  type TimeClass,
} from '@movetrace/core';

const DEPTH = 14;
const BAND = 200;
const LOWEST = 800;
const HIGHEST = 2400;
const CLASSES: Partial<Record<string, TimeClass>> = {
  Bullet: 'bullet',
  Blitz: 'blitz',
  Rapid: 'rapid',
};

interface Picked {
  id: string;
  band: number;
  timeClass: TimeClass;
  white: number;
  black: number;
  result: string;
  timeControl: string;
  pgn: string;
}

const [step, ...args] = process.argv.slice(2);
if (step === 'pick') await pick(args[0]!, Number(args[1]));
else if (step === 'analyze')
  await analyze(args[0]!, args[1]!, Number(args[2] ?? 0), Number(args[3] ?? 1));
else if (step === 'average') average(args[0]!, args[1]!, args.slice(2));
else throw new Error('Steps: pick, analyze, average');

/** Reads PGN from stdin and keeps a uniform random sample per time control and band. */
async function pick(out: string, perBand: number) {
  const bins = new Map<string, { seen: number; games: Picked[] }>();
  let tags: Record<string, string> = {};
  let read = 0;
  for await (const line of createInterface({ input: process.stdin })) {
    const tag = /^\[(\w+) "(.*)"\]$/.exec(line);
    if (tag) {
      tags[tag[1]!] = tag[2]!;
      continue;
    }
    if (!line.startsWith('1. ')) continue;
    const t = tags;
    tags = {};
    read++;
    // "Rated Blitz game", and also "Rated Blitz tournament ...".
    const timeClass = CLASSES[/^Rated (\w+) /.exec(t.Event ?? '')?.[1] ?? ''];
    const white = Number(t.WhiteElo);
    const black = Number(t.BlackElo);
    const band = Math.floor((white + black) / 2 / BAND) * BAND;
    if (!timeClass || !(Math.abs(white - black) <= PEER_RATING_GAP)) continue;
    if (band < LOWEST || band >= HIGHEST || t.WhiteTitle === 'BOT' || t.BlackTitle === 'BOT')
      continue;
    if (t.Termination !== 'Normal' && t.Termination !== 'Time forfeit') continue;
    if (!/ 2\. .* 5\. /.test(line)) continue; // over before move 5: nobody really played
    const bin = bins.get(`${timeClass} ${band}`) ?? { seen: 0, games: [] };
    bins.set(`${timeClass} ${band}`, bin);
    bin.seen++;
    // Reservoir sampling: every game seen so far has the same chance to be in the sample.
    const slot =
      bin.games.length < perBand ? bin.games.length : Math.floor(Math.random() * bin.seen);
    if (slot < perBand)
      bin.games[slot] = {
        id: t.Site!.split('/').pop()!,
        band,
        timeClass,
        white,
        black,
        result: t.Result!,
        timeControl: t.TimeControl!,
        pgn: line,
      };
  }
  const lists = [...bins.values()].map((b) => b.games);
  // One game of every band in turn, so a run that is stopped early is still balanced.
  const mixed = Array.from({ length: perBand }, (_, i) => lists.flatMap((l) => l[i] ?? [])).flat();
  writeFileSync(out, JSON.stringify(mixed));
  console.log(`${read} games read, ${mixed.length} picked`);
  for (const [name, b] of [...bins].sort()) console.log(name, b.seen, b.games.length);
}

/** The app's engine file, run by Node instead of a browser worker. */
function startEngine() {
  const require = createRequire(import.meta.url);
  const bin = join(dirname(require.resolve('stockfish/package.json')), 'bin');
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
    newGame: () => send('ucinewgame'),
    position: (fen: string, depth: number) =>
      new Promise<PositionAnalysis>((resolve) => {
        let last: ReturnType<typeof parseInfoAnyLine> = null;
        onLine = (line) => {
          last = parseInfoAnyLine(line) ?? last;
          const best = parseBestMove(line);
          if (best === undefined || !line.startsWith('bestmove')) return;
          resolve({ eval: toWhiteView(last!.score, fen), bestUci: best });
        };
        send(`position fen ${fen}`);
        send(`go depth ${depth}`);
      }),
  };
}

const NONE: Part = { sum: 0, n: 0 };

async function analyze(from: string, out: string, part: number, parts: number) {
  const picked = JSON.parse(readFileSync(from, 'utf8')) as Picked[];
  const done = new Set(
    existsSync(out)
      ? readFileSync(out, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((l) => (JSON.parse(l) as { id: string }).id)
      : [],
  );
  const engine = startEngine();
  for (const [i, p] of picked.entries()) {
    if (i % parts !== part || done.has(p.id)) continue;
    const chess = new Chess();
    // Not loadPgn: it refuses two comments in a row, which analyzed Lichess games have.
    for (const san of pgnSans(p.pgn)) chess.move(san.replace(/[?!]+$/, ''));
    const plies = chess
      .history({ verbose: true })
      .map((m) => ({ uci: m.lan, fenBefore: m.before, fenAfter: m.after }));
    const fens = [...plies.map((m) => m.fenBefore), chess.fen()];
    engine.newGame();
    const positions = await scanGame(plies, DEPTH, (i, depth) => engine.position(fens[i]!, depth));
    const game: Game = {
      id: p.id,
      platform: 'chesscom',
      platformGameId: p.id,
      account: '',
      url: '',
      pgn: p.pgn,
      playedAt: 0,
      timeClass: p.timeClass,
      timeControl: p.timeControl.replace(/\+0$/, ''),
      color: 'white',
      result: p.result === '1-0' ? 'win' : p.result === '0-1' ? 'loss' : 'draw',
      opponent: '',
      playerRating: p.white,
      opponentRating: p.black,
      openingEco: null,
    };
    const facts = gameFacts(game, { depth: DEPTH, positions }, fens.slice(0, -1).map(positionKey));
    if (!facts) throw new Error(`${p.id}: moves and positions don't line up`);
    const line = { id: p.id, band: p.band, timeClass: p.timeClass, rows: rowsOf(facts) };
    appendFileSync(out, JSON.stringify(line) + '\n');
  }
  engine.stop();
}

/** Both players of a game together, because they share its good or bad day. */
function rowsOf(g: GameFacts): Record<string, Part> {
  return Object.fromEntries(
    PEER_ROWS.map((row) => {
      const a = row.part(g, true);
      const b = row.part(g, false);
      return [row.id, { sum: a.sum + b.sum, n: a.n + b.n }];
    }),
  );
}

function average(out: string, source: string, files: string[]) {
  const lines = files.flatMap((f) =>
    readFileSync(f, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(
        (l) => JSON.parse(l) as { band: number; timeClass: TimeClass; rows: Record<string, Part> },
      ),
  );
  const bands: LevelBand[] = [];
  for (const timeClass of ['bullet', 'blitz', 'rapid'] as const) {
    const own: LevelBand[] = [];
    for (let min = LOWEST; min < HIGHEST; min += BAND) {
      const games = lines.filter((l) => l.timeClass === timeClass && l.band === min);
      if (games.length)
        own.push({ timeClass, min, max: min + BAND, games: games.length, rows: {} });
    }
    for (const { id } of PEER_ROWS) {
      // Left out: the share of the clock left depends on the exact time control, and
      // Lichess's "rapid" mixes 10+0 with 15+10 and 30+20 in its own proportions.
      if (id === 'clock') continue;
      const points = own.flatMap((band) => {
        const games = lines.filter((l) => l.timeClass === timeClass && l.band === band.min);
        // An error estimated from a few games can come out tiny and pull the whole line.
        if (games.filter((g) => (g.rows[id] ?? NONE).n > 0).length < 10) return [];
        const r = ratioWithError(games.map((g) => g.rows[id] ?? NONE));
        return r && r.se > 0 ? [{ x: band.min + BAND / 2, y: r.value, se: r.se }] : [];
      });
      const line = fitLine(points);
      console.log(
        timeClass,
        id,
        points.map((p) => `${p.y.toFixed(1)}±${p.se.toFixed(1)}`).join(' '),
        `| line ${line.at(1000).value.toFixed(1)} to ${line.at(2200).value.toFixed(1)}`,
        `| misfit ${line.misfit.toFixed(1)} for ${points.length - 2} spare points`,
      );
      for (const band of own) {
        const { value, se } = line.at(band.min + BAND / 2);
        band.rows[id] = [Math.round(value * 100) / 100, Math.round(se * 1000) / 1000];
      }
    }
    bands.push(...own);
  }
  writeFileSync(out, JSON.stringify({ source, depth: DEPTH, bands }) + '\n');
}

/**
 * One band alone swings by chance, so 1400 could look better than 1600. A straight line
 * through all bands of a time control uses every game for every band. Bands with a smaller
 * error pull harder. `misfit` (chi-squared) should be about the number of points minus 2;
 * much more would mean that the truth is not a straight line.
 */
function fitLine(points: { x: number; y: number; se: number }[]) {
  const mid = points.reduce((s, p) => s + p.x, 0) / points.length;
  let [w, wx, wxx, wy, wxy] = [0, 0, 0, 0, 0];
  for (const p of points) {
    const k = 1 / p.se ** 2;
    const x = p.x - mid;
    w += k;
    wx += k * x;
    wxx += k * x * x;
    wy += k * p.y;
    wxy += k * x * p.y;
  }
  const det = w * wxx - wx * wx;
  const dof = points.length - 2;
  const slope = (w * wxy - wx * wy) / det;
  const base = (wxx * wy - wx * wxy) / det;
  const at = (rating: number) => {
    const x = rating - mid;
    return {
      value: base + slope * x,
      // Where the bands scatter more than their errors explain, the line is less certain.
      se: Math.sqrt((wxx - 2 * x * wx + x * x * w) / det) * Math.sqrt(Math.max(1, misfit / dof)),
    };
  };
  const misfit = points.reduce((s, p) => s + ((p.y - base - slope * (p.x - mid)) / p.se) ** 2, 0);
  return { at, misfit };
}
