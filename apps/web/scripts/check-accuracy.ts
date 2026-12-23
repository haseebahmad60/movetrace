// Checks the app's verdicts against a stronger engine, per playing level and time control
// (decision D-240). Run it again when the engine file, the depth or the rules change.
//
// The app uses the small Stockfish network at depth 14, and depth 16 to check a puzzle
// answer. The judge is the full Stockfish 19 network, from the same npm package, with about
// four times as many positions per move. Where the two disagree, `again` gives the judge
// three times more still, so a disagreement is not the judge's own haste.
//
//   tsx check-accuracy.ts analyze games.json games.jsonl [part] [parts]
//   tsx check-accuracy.ts judge games.jsonl judged.jsonl [part] [parts]
//   tsx check-accuracy.ts answers judged.jsonl answers.jsonl [part] [parts]
//   tsx check-accuracy.ts again judged.jsonl again.jsonl [part] [parts]
//   tsx check-accuracy.ts report judged*.jsonl answers*.jsonl again*.jsonl
//
// games.json is the sample made by `build-levels.ts pick`: random rated Lichess games (CC0).
// tsx is installed in apps/api: `pnpm --filter @movetrace/api exec tsx ../web/scripts/...`.
// Every step continues where it stopped, and several parts can run side by side.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { Chess } from 'chess.js';
import {
  classifyMove,
  closeAnswer,
  goodAnswer,
  INACCURACY_DROP,
  MISTAKE_DROP,
  moverOf,
  parseBestMove,
  parseInfoAnyLine,
  pgnSans,
  seededRng,
  toWhiteView,
  winFor,
  type Eval,
  type MistakeKind,
} from '@movetrace/core';

const APP = { file: 'stockfish-19-lite-single.js', go: 'depth 14', answer: 'depth 16' };
const JUDGE = {
  file: 'stockfish-19-single.js',
  go: 'depth 18 nodes 300000',
  again: 'depth 24 nodes 1000000',
};

const LEVELS = [
  { name: 'beginner', min: 800, perBand: 9 },
  { name: 'club', min: 1200, perBand: 6 },
  { name: 'advanced', min: 1800, perBand: 6 },
];
const levelOf = (band: number) => LEVELS.filter((l) => band >= l.min).at(-1)!;

/** How many moves to judge per level and time control. */
const SAMPLE = { flagged: 40, near: 15, fine: 30, answers: 15 };

interface Picked {
  id: string;
  band: number;
  timeClass: string;
  result: string;
  pgn: string;
}
interface Analyzed extends Omit<Picked, 'pgn'> {
  moves: string[];
  fens: string[];
  positions: { eval: Eval; bestUci: string | null }[];
}
type Group = 'flagged' | 'near' | 'fine';
interface Judged {
  id: string;
  group: Group;
  level: string;
  timeClass: string;
  /** How many moves of this group and cell there were, so a sample can be scaled up. */
  of: number;
  ply: number;
  fen: string;
  played: string;
  best: string;
  appKind: MistakeKind | null;
  appDrop: number;
  appWin: number;
  /** The judge: the kind it gives, the points the move lost and the points `best` lost. */
  kind: MistakeKind | null;
  drop: number;
  bestDrop: number;
  judgeBest: string;
}
interface Answer {
  id: string;
  level: string;
  timeClass: string;
  uci: string;
  verdict: 'right' | 'close' | 'wrong';
  drop: number;
}

const [step, ...args] = process.argv.slice(2);
const part = Number(args[2] ?? 0);
const parts = Number(args[3] ?? 1);
if (step === 'analyze') await analyze(args[0]!, args[1]!);
else if (step === 'judge') await judge(args[0]!, args[1]!);
else if (step === 'answers') await answers(args[0]!, args[1]!);
else if (step === 'again') await again(args[0]!, args[1]!);
else if (step === 'report') report(args);
else throw new Error('Steps: analyze, judge, answers, again, report');

function readLines<T>(file: string): T[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as T);
}

/** Runs `work` on this part's items that are not in `out` yet. */
async function resume<T extends { id: string }>(
  items: T[],
  out: string,
  work: (item: T) => Promise<object[]>,
) {
  const done = new Set(readLines<{ id: string }>(out).map((l) => l.id));
  for (const [i, item] of items.entries()) {
    if (i % parts !== part || done.has(item.id)) continue;
    const lines = await work(item);
    appendFileSync(out, lines.map((l) => JSON.stringify(l) + '\n').join(''));
  }
}

function startEngine(file: string, hash: number) {
  const require = createRequire(import.meta.url);
  const bin = join(dirname(require.resolve('stockfish/package.json')), 'bin');
  const child = spawn(process.execPath, [join(bin, file)], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  let onLine: (line: string) => void = () => {};
  createInterface({ input: child.stdout }).on('line', (l) => onLine(l));
  const send = (s: string) => child.stdin.write(`${s}\n`);
  send('uci');
  send(`setoption name Hash value ${hash}`);
  return {
    stop: () => child.kill(),
    newGame: () => send('ucinewgame'),
    /** The `lines` best moves, best first. Empty lines when the game is over. */
    search: (fen: string, go: string, lines = 1) =>
      new Promise<{ eval: Eval; bestUci: string | null }[]>((resolve) => {
        const found: { eval: Eval; bestUci: string | null }[] = [];
        onLine = (line) => {
          const info = parseInfoAnyLine(line);
          if (info)
            found[info.multipv - 1] = {
              eval: toWhiteView(info.score, fen),
              bestUci: info.pv[0] ?? null,
            };
          if (line.startsWith('bestmove')) {
            if (lines === 1) found[0]!.bestUci = parseBestMove(line) ?? null;
            resolve(found);
          }
        };
        send(`setoption name MultiPV value ${lines}`);
        send(`position fen ${fen}`);
        send(`go ${go}`);
      }),
  };
}

function after(fen: string, uci: string): string {
  const chess = new Chess(fen);
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return chess.fen();
}

/** Step 1: what the app would store for each game. */
async function analyze(from: string, out: string) {
  const all = JSON.parse(readFileSync(from, 'utf8')) as Picked[];
  const count = new Map<string, number>();
  const picked = all.filter((g) => {
    const bin = `${g.timeClass} ${g.band}`;
    const n = (count.get(bin) ?? 0) + 1;
    count.set(bin, n);
    return n <= levelOf(g.band).perBand;
  });
  const engine = startEngine(APP.file, 16);
  await resume(picked, out, async ({ pgn, ...g }) => {
    const chess = new Chess();
    for (const san of pgnSans(pgn)) chess.move(san.replace(/[?!]+$/, ''));
    const history = chess.history({ verbose: true });
    const fens = [...history.map((m) => m.before), chess.fen()];
    engine.newGame();
    const positions = [];
    for (const fen of fens) positions.push((await engine.search(fen, APP.go))[0]!);
    return [{ ...g, moves: history.map((m) => m.lan), fens, positions } satisfies Analyzed];
  });
  engine.stop();
}

type Task = Omit<Judged, 'kind' | 'drop' | 'bestDrop' | 'judgeBest'>;

/** Step 2: a sample of the app's mistakes, near misses and fine moves, judged. */
async function judge(from: string, out: string) {
  const cells = new Map<string, Task[]>();
  // Sorted, so every part draws the same sample whatever order the files were joined in.
  const games = readLines<Analyzed>(from).sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const g of games)
    g.moves.forEach((played, ply) => {
      const before = g.positions[ply]!;
      const next = g.positions[ply + 1]!;
      // An only move can't be a mistake, and says nothing about the app.
      if (!before.bestUci || new Chess(g.fens[ply]).moves().length < 2) return;
      const mover = moverOf(ply);
      const appWin = winFor(before.eval, mover);
      const drop = played === before.bestUci ? 0 : Math.max(0, appWin - winFor(next.eval, mover));
      const c = classifyMove({
        ply,
        evalBefore: before.eval,
        evalAfter: next.eval,
        playedUci: played,
        bestUci: before.bestUci,
      });
      const group: Group = c ? 'flagged' : drop >= INACCURACY_DROP ? 'near' : 'fine';
      const level = levelOf(g.band).name;
      const cell = `${group} ${level} ${g.timeClass}`;
      cells.set(cell, [
        ...(cells.get(cell) ?? []),
        {
          id: `${g.id}:${ply}`,
          group,
          level,
          timeClass: g.timeClass,
          of: 0,
          ply,
          fen: g.fens[ply]!,
          played,
          best: before.bestUci,
          appKind: c?.kind ?? null,
          appDrop: drop,
          appWin,
        },
      ]);
    });
  const rng = seededRng(240);
  const samples = [...cells.keys()].sort().map((cell) => {
    const list = cells.get(cell)!;
    return list
      .map((t) => ({ t: { ...t, of: list.length }, key: rng() }))
      .sort((a, b) => a.key - b.key)
      .slice(0, SAMPLE[list[0]!.group])
      .map(({ t }) => t);
  });
  // One move of every cell in turn, so a run that is stopped early is still balanced.
  const most = Math.max(...samples.map((l) => l.length));
  const tasks = Array.from({ length: most }, (_, i) => samples.flatMap((l) => l[i] ?? [])).flat();
  await judgeAll(tasks, out, JUDGE.go);
}

/** Step 4: the moves where app and judge disagree, judged deeper. */
async function again(from: string, out: string) {
  await judgeAll(readLines<Judged>(from).filter(disputed), out, JUDGE.again);
}

function disputed(j: Judged): boolean {
  if (j.group !== 'flagged') return j.kind !== null;
  return j.drop < MISTAKE_DROP || j.bestDrop >= INACCURACY_DROP;
}

async function judgeAll(tasks: Task[], out: string, go: string) {
  const engine = startEngine(JUDGE.file, 64);
  await resume(tasks, out, async (t) => {
    engine.newGame();
    const mover = moverOf(t.ply);
    const top = (await engine.search(t.fen, go))[0]!;
    const played = (await engine.search(after(t.fen, t.played), go))[0]!;
    const best = top.bestUci === t.best ? top : (await engine.search(after(t.fen, t.best), go))[0]!;
    const win = winFor(top.eval, mover);
    const c = classifyMove({
      ply: t.ply,
      evalBefore: top.eval,
      evalAfter: played.eval,
      playedUci: t.played,
      bestUci: top.bestUci!,
    });
    return [
      {
        ...t,
        kind: c?.kind ?? null,
        drop: t.played === top.bestUci ? 0 : Math.max(0, win - winFor(played.eval, mover)),
        bestDrop: Math.max(0, win - winFor(best.eval, mover)),
        judgeBest: top.bestUci!,
      } satisfies Judged,
    ];
  });
  engine.stop();
}

/** Step 3: the most tempting other answers to a puzzle, with the app's verdict and the judge's. */
async function answers(from: string, out: string) {
  const count = new Map<string, number>();
  const tasks = readLines<Judged>(from)
    .filter((j) => j.group === 'flagged')
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .filter((j) => {
      const cell = `${j.level} ${j.timeClass}`;
      count.set(cell, (count.get(cell) ?? 0) + 1);
      return count.get(cell)! <= SAMPLE.answers;
    });
  const app = startEngine(APP.file, 16);
  const strong = startEngine(JUDGE.file, 64);
  await resume(tasks, out, async (t) => {
    const mover = moverOf(t.ply);
    const others = (await app.search(t.fen, 'depth 12', 6))
      .map((l) => l.bestUci!)
      .filter((uci) => uci !== t.best && uci !== t.played)
      .slice(0, 4);
    strong.newGame();
    const win = winFor((await strong.search(t.fen, JUDGE.go))[0]!.eval, mover);
    const lines: Answer[] = [];
    for (const uci of others) {
      const fen = after(t.fen, uci);
      const quick = (await app.search(fen, APP.answer))[0]!.eval;
      const deep = (await strong.search(fen, JUDGE.go))[0]!.eval;
      lines.push({
        id: t.id,
        level: t.level,
        timeClass: t.timeClass,
        uci,
        verdict: goodAnswer(mover, t.appWin, quick)
          ? 'right'
          : closeAnswer(mover, t.appWin, quick)
            ? 'close'
            : 'wrong',
        drop: Math.max(0, win - winFor(deep, mover)),
      });
    }
    return lines;
  });
  app.stop();
  strong.stop();
}

/** Step 5: the tables of docs/accuracy-check.md. */
function report(files: string[]) {
  const load = <T>(name: string) =>
    files.filter((f) => f.includes(name)).flatMap((f) => readLines<T>(f));
  // The deeper look wins where there is one.
  const deeper = new Map(load<Judged>('again').map((j) => [j.id, j]));
  const judged = load<Judged>('judged').map((j) => deeper.get(j.id) ?? j);
  const cellOf = (j: Judged) => `${j.group} ${j.level} ${j.timeClass}`;
  const inCell = new Map<string, number>();
  for (const j of judged) inCell.set(cellOf(j), (inCell.get(cellOf(j)) ?? 0) + 1);
  const given = load<Answer>('answers');
  const pct = (n: number, of: number) => (of ? `${((100 * n) / of).toFixed(1)}%` : '-');
  const cuts: [string, (x: { level: string; timeClass: string }) => boolean][] = [
    ...LEVELS.map((l) => [l.name, (x) => x.level === l.name] as (typeof cuts)[number]),
    ...['bullet', 'blitz', 'rapid'].map(
      (t) => [t, (x) => x.timeClass === t] as (typeof cuts)[number],
    ),
    ['all', () => true],
  ];
  const rows = cuts.map(([name, keep]) => {
    const flagged = judged.filter((j) => j.group === 'flagged' && keep(j));
    const rest = judged.filter((j) => j.group !== 'flagged' && keep(j));
    const sum = (list: Judged[]) => list.reduce((s, j) => s + j.of / inCell.get(cellOf(j))!, 0);
    const real = sum(flagged.filter((j) => j.drop >= MISTAKE_DROP));
    const missed = sum(rest.filter((j) => j.kind !== null));
    const wins = flagged.filter((j) => j.appKind === 'missed_win');
    const a = given.filter(keep);
    const right = a.filter((x) => x.verdict === 'right');
    const refused = a.filter((x) => x.verdict !== 'right');
    return {
      name,
      judged: flagged.length,
      real: pct(flagged.filter((j) => j.drop >= MISTAKE_DROP).length, flagged.length),
      '10-20': flagged.filter((j) => j.drop < MISTAKE_DROP && j.drop >= INACCURACY_DROP).length,
      '<10': flagged.filter((j) => j.drop < INACCURACY_DROP).length,
      'best move ok': pct(
        flagged.filter((j) => j.bestDrop < INACCURACY_DROP).length,
        flagged.length,
      ),
      found: pct(real, real + missed),
      'missed wins real': `${wins.filter((j) => j.kind === 'missed_win').length}/${wins.length}`,
      'right: bad 20+': `${right.filter((x) => x.drop >= MISTAKE_DROP).length}/${right.length}`,
      'right: 10-20': right.filter((x) => x.drop < MISTAKE_DROP && x.drop >= INACCURACY_DROP)
        .length,
      'refused: good': `${refused.filter((x) => x.drop < INACCURACY_DROP).length}/${refused.length}`,
      'wrong: good': a.filter((x) => x.verdict === 'wrong' && x.drop < INACCURACY_DROP).length,
    };
  });
  console.table(rows);
}
