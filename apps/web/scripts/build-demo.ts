// Builds public/sample/demo.json: the demo games, with their analysis already done (D-570).
//
// Source: the open games of Lichess (CC0, https://database.lichess.org/#standard_games). Give
// it a PGN file with games of one player, oldest first, and that player's name:
//   tsx build-demo.ts games.pgn <player> public/sample/demo.json [engines]
// tsx is installed in apps/api: `pnpm --filter @movetrace/api exec tsx ../web/scripts/...`.
//
// The names never reach the file: the player is "demo player", the others "Opponent 1" and so
// on, and nothing says which player it was. The scan is the app's own (`scanGame`). Mistakes and
// puzzles are not in the file, only how many moves were good instead of each mistake (D-550).
// The browser makes them with the rules of that day, so the file has to be made again only when
// the engine or its depth changes.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import {
  countGoodMoves,
  drawAtEnd,
  findMistakes,
  GOOD_MOVES_SEARCHED,
  LINE_LENGTH,
  parseBestMove,
  parseInfoAnyLine,
  pliesFromPgn,
  positionHistories,
  scanGame,
  sideToMove,
  toWhiteView,
  type Eval,
  type PositionAnalysis,
  type PositionHistory,
  packPosition,
} from '@movetrace/core';
import { DEMO_ACCOUNT, type DemoFile, type DemoGame } from '../src/games/demo-file';

const GAMES = 150;
/** Shorter games were given up at once, and show nothing. */
const MIN_PLIES = 20;
/** The player had a few very long days. Spread like this, they look like two months. */
const GAMES_A_DAY = 5;
const DAYS_BETWEEN = 2;
const DAY = 86_400;
const DEPTH = 14;

const [from, player, out, engines = '4'] = process.argv.slice(2) as [
  string,
  string,
  string,
  string,
];

interface Raw {
  tags: Record<string, string>;
  moves: string;
}

function readPgn(text: string): Raw[] {
  return text
    .split(/\n\n(?=\[)/)
    .map((game) => ({
      tags: Object.fromEntries(
        [...game.matchAll(/^\[(\w+) "(.*)"\]$/gm)].map((m) => [m[1]!, m[2]!]),
      ),
      moves: game.replace(/^\[.*\]$/gm, '').trim(),
    }))
    .filter((g) => g.moves);
}

/** "Italian Game: Two Knights" as Chess.com links it, which is where the app reads the name. */
const openingLink = (name: string) =>
  `https://www.chess.com/openings/${name.replace(/['’?]/g, '').replace(/[^A-Za-z0-9]+/g, '-')}`;

const names = new Map<string, string>();
const nameOf = (real: string) => {
  if (real === player) return DEMO_ACCOUNT;
  if (!names.has(real)) names.set(real, `Opponent ${names.size + 1}`);
  return names.get(real)!;
};

function ending({ Result, Termination }: Record<string, string>, winner: string, moves: string) {
  if (Result === '1/2-1/2') return 'Game drawn';
  const how =
    Termination === 'Time forfeit'
      ? 'on time'
      : moves.includes('#')
        ? 'by checkmate'
        : 'by resignation';
  return `${winner} won ${how}`;
}

const picked = readPgn(readFileSync(from, 'utf8'))
  .filter((g) => g.tags.TimeControl === '600+0' && g.tags.Result !== '*')
  .filter((g) => g.tags.Termination !== 'Abandoned')
  .filter((g) => (g.moves.match(/%clk/g)?.length ?? 0) >= MIN_PLIES)
  .slice(-GAMES);

const games = picked.map(({ tags, moves }, i): Omit<DemoGame, 'positions' | 'good'> => {
  const color = tags.White === player ? 'white' : 'black';
  const [white, black] = [nameOf(tags.White!), nameOf(tags.Black!)];
  const won = tags.Result === '1-0' ? 'white' : tags.Result === '0-1' ? 'black' : null;
  const header = {
    White: white,
    Black: black,
    Result: tags.Result!,
    ECO: tags.ECO!,
    ECOUrl: openingLink(tags.Opening!),
    TimeControl: '600',
    Termination: ending(tags, won === 'black' ? black : white, moves),
  };
  const pgn = [
    ...Object.entries(header).map(([k, v]) => `[${k} "${v}"]`),
    '',
    // As Chess.com writes them, and without marks such as "?!" a server may have added.
    moves.replace(/\{ \[%clk ([\d:]+)\] \}/g, '{[%clk $1]}').replace(/[?!]+(?= )/g, ''),
  ].join('\n');
  // The evening of a day, one game after the other. Counted back from the newest game.
  const session = Math.floor((picked.length - 1 - i) / GAMES_A_DAY);
  const inDay = (picked.length - 1 - i) % GAMES_A_DAY;
  return {
    pgn,
    ago: session * DAYS_BETWEEN * DAY + inDay * 25 * 60,
    color,
    result: won === null ? 'draw' : won === color ? 'win' : 'loss',
    opponent: color === 'white' ? black : white,
    rating: Number(tags[color === 'white' ? 'WhiteElo' : 'BlackElo']),
    opponentRating: Number(tags[color === 'white' ? 'BlackElo' : 'WhiteElo']),
  };
});

/** The engine as the app starts it (engine.ts): the same file, memory and position history. */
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
  const go = (fen: string, { fen: start, moves }: PositionHistory, depth: number) => {
    send(moves.length ? `position fen ${start} moves ${moves.join(' ')}` : `position fen ${fen}`);
    send(`go depth ${depth}`);
  };
  return {
    stop: () => child.kill(),
    newGame: () => send('ucinewgame'),
    /** How many moves were good here, as goodMovesFor asks in the app. */
    goodMoves: async (fen: string, history: PositionHistory) => {
      const evals: Eval[] = [];
      send(`setoption name MultiPV value ${GOOD_MOVES_SEARCHED}`);
      await new Promise<void>((resolve) => {
        onLine = (line) => {
          const info = parseInfoAnyLine(line);
          if (info) evals[info.multipv - 1] = toWhiteView(info.score, fen);
          if (line.startsWith('bestmove')) resolve();
        };
        go(fen, history, DEPTH);
      });
      send('setoption name MultiPV value 1');
      return Math.max(1, countGoodMoves(sideToMove(fen), evals));
    },
    search: (fen: string, history: PositionHistory, depth: number) =>
      new Promise<PositionAnalysis>((resolve) => {
        const found: PositionAnalysis = { eval: { cp: 0 }, bestUci: null, pv: [] };
        onLine = (line) => {
          const info = parseInfoAnyLine(line);
          if (info?.multipv === 1) {
            found.eval = toWhiteView(info.score, fen);
            found.pv = info.pv.slice(0, LINE_LENGTH);
          }
          if (line.startsWith('bestmove')) {
            found.bestUci = parseBestMove(line) ?? null;
            resolve(found);
          }
        };
        go(fen, history, depth);
      }),
  };
}

const done: DemoGame[] = [];
const todo = games.map((g, i) => ({ g, i }));
let count = 0;
await Promise.all(
  Array.from({ length: Number(engines) }, async () => {
    const engine = startEngine();
    for (let next = todo.shift(); next; next = todo.shift()) {
      const { g, i } = next;
      const plies = pliesFromPgn(g.pgn);
      const fens = [...plies.map((p) => p.fenBefore), plies.at(-1)!.fenAfter];
      const histories = positionHistories(plies);
      const draw = drawAtEnd(plies);
      engine.newGame();
      const positions = await scanGame<PositionAnalysis>(plies, DEPTH, async (k, depth) =>
        draw && k === plies.length
          ? { eval: { cp: 0 }, bestUci: null, pv: [], draw }
          : engine.search(fens[k]!, histories[k]!, depth),
      );
      const good: DemoGame['good'] = {};
      for (const { ply, fenBefore } of findMistakes('', plies, positions, g.color, '600'))
        good[ply] = await engine.goodMoves(fenBefore, histories[ply]!);
      done[i] = { ...g, positions: positions.map(packPosition), good };
      if (++count % 10 === 0) console.log(`${count} of ${games.length}`);
    }
    engine.stop();
  }),
);

const file: DemoFile = { depth: DEPTH, games: done };
writeFileSync(out, `${JSON.stringify(file)}\n`);
console.log(`${done.length} games, ${names.size} opponents`);
