import { beforeAll, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { insight, peerReport, positionKey, structureKey, type Game } from '@movetrace/core';
import { db, type GameAnalysis, type StoredMistake } from '../src/data/db';
import { loadClockReport, loadPlayChanges } from '../src/progress/reports';
import { loadGameFacts } from '../src/progress/facts';
import { loadPlan, loadWeek } from '../src/home/priority';
import { loadPlayed } from '../src/progress/rating';
import { loadGameRows, loadGameStats, loadHomeStart } from '../src/progress/stats';
import { loadPuzzleQueue, sessionChoices, themeCounts } from '../src/puzzles/puzzle-queue';
import { loadDejaVu, setKeysWorkerFactory, type KeysWorker } from '../src/dejavu/dejavu';
import { dejaVuLines } from '../src/dejavu/dejavu-lists';
import { replayKeys } from '../src/data/keys';
import { JOBS, runJob, type Job } from '../src/data/heavy-jobs';

/** Deja vu replays games in a worker; here it runs in-process. */
setKeysWorkerFactory(() => {
  const w: KeysWorker = {
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    postMessage: (games: { id: string; pgn: string }[]) =>
      setTimeout(() => w.onmessage?.({ data: replayKeys(games) } as MessageEvent), 0),
    terminate: () => {},
  };
  return w;
});

/*
 * Scale check (Phase D): 2,000 analyzed games with 5 mistakes each must load the
 * heavy pages' data in reasonable time. fake-indexeddb in Node is slower than a real
 * browser's IndexedDB, so the limits here are loose; the printed times are what to
 * compare between changes.
 */
const GAMES = 2000;

/** A legal 60-ply game with clock comments, built once and reused for every game. */
function sampleGame() {
  const chess = new Chess();
  const sans: string[] = [];
  const fens: string[] = [];
  let seed = 7;
  for (let i = 0; i < 60 && !chess.isGameOver(); i++) {
    const moves = chess.moves();
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    fens.push(chess.fen());
    const san = moves[seed % moves.length]!;
    chess.move(san);
    sans.push(san);
  }
  fens.push(chess.fen());
  let pgn = '';
  sans.forEach((san, i) => {
    const clk = Math.max(1, 180 - i * 3);
    if (i % 2 === 0) pgn += `${i / 2 + 1}. `;
    pgn += `${san} {[%clk 0:${String(Math.floor(clk / 60)).padStart(2, '0')}:${String(clk % 60).padStart(2, '0')}]} `;
  });
  return { pgn: `${pgn}*`, fens, plies: sans.length };
}

beforeAll(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  const { pgn, fens, plies } = sampleGame();
  const games: Game[] = [];
  const analyses: GameAnalysis[] = [];
  const mistakes: StoredMistake[] = [];
  for (let g = 0; g < GAMES; g++) {
    const id = `chesscom:${g}`;
    games.push({
      id,
      platform: 'chesscom',
      account: 'tester',
      platformGameId: String(g),
      url: 'https://www.chess.com/game/live/1',
      pgn,
      playedAt: g * 60_000,
      timeControl: '180',
      timeClass: g % 3 ? 'blitz' : 'rapid',
      color: g % 2 ? 'black' : 'white',
      result: g % 3 ? 'win' : 'loss',
      opponent: 'x',
      playerRating: 1200 + (g % 200),
      opponentRating: 1200,
      openingEco: null,
    });
    analyses.push({
      gameId: id,
      depth: 12,
      positions: fens.map((_, i) => ({ eval: { cp: (i % 7) * 20 - 60 }, bestUci: null })),
      analyzedAt: g,
      ms: 1000,
    });
    for (let k = 0; k < 5; k++) {
      const ply = (g % 2) + k * 10;
      if (ply >= plies) continue;
      mistakes.push({
        id: `${id}:${ply}`,
        gameId: id,
        ply,
        fenBefore: fens[ply]!,
        playedSan: 'x',
        playedUci: 'a2a3',
        bestUci: 'a2a4',
        kind: k === 0 ? 'blunder' : 'mistake',
        winBefore: 60,
        winAfter: 30,
        drop: 30,
        phase: k < 2 ? 'opening' : 'middlegame',
        clockSeconds: Math.max(1, 180 - ply * 3),
        positionKey: positionKey(fens[ply]!),
        structureKey: structureKey(fens[ply]!),
        motifs: k === 1 ? ['fork'] : [],
      } as StoredMistake);
    }
  }
  await db.games.bulkAdd(games);
  await db.analyses.bulkAdd(analyses);
  await db.mistakes.bulkAdd(mistakes);
}, 120_000);

async function timed<T>(label: string, f: () => Promise<T>): Promise<T> {
  const t = performance.now();
  const out = await f();
  console.log(`${label}: ${Math.round(performance.now() - t)} ms`);
  return out;
}

describe(`with ${GAMES} analyzed games`, () => {
  it('loads the games overview', async () => {
    await timed('loadHomeStart', () => loadHomeStart());
    const rows = await timed('loadGameRows (first)', () => loadGameRows());
    expect(rows.filter((r) => r.analyzed)).toHaveLength(GAMES);
    await timed('loadGameRows (again)', () => loadGameRows());
  }, 60_000);

  it('loads trend stats', async () => {
    expect(await timed('loadGameStats', () => loadGameStats())).toHaveLength(GAMES);
  }, 60_000);

  it('builds the clock report', async () => {
    const r = await timed('loadClockReport', () => loadClockReport());
    expect(r.gamesWithClocks).toBe(GAMES);
    expect(Object.values(r.all).reduce((s, c) => s + c.errors, 0)).toBe(GAMES * 5);
  }, 60_000);

  it('says what changed, for every range', async () => {
    const r = await timed('loadPlayChanges', () => loadPlayChanges());
    // 20, 50, 100, 200 and half of all blitz games.
    expect(r.blitz!.byWindow.map((c) => c.window)).toEqual([20, 50, 100, 200, 666]);
  }, 60_000);

  it('loads the games behind the rating', async () => {
    const { classes, rated } = await timed('loadPlayed', () => loadPlayed());
    expect(classes[0]).toMatchObject({ timeClass: 'blitz', games: 1333, analyzed: 1333 });
    expect(rated).toHaveLength(GAMES);
  }, 60_000);

  it('finds and ranks the deja vu page', async () => {
    const data = await timed('loadDejaVu', () => loadDejaVu());
    const lines = await timed('dejaVuLines', () => dejaVuLines(data, {}));
    expect(lines.analyzed).toBe(GAMES);
    // Every game is the same one here, so each color is one line.
    expect(lines.all.positions).toHaveLength(2);
  }, 60_000);

  it('builds the deja vu-aware puzzle queue', async () => {
    // The first call replays every game once for deja vu keys; later calls use the cache.
    const first = await timed('loadPuzzleQueue (first)', () => loadPuzzleQueue('shuffled'));
    const again = await timed('loadPuzzleQueue (again)', () => loadPuzzleQueue('shuffled'));
    expect(first.length).toBeGreaterThan(0);
    expect(again.length).toBe(first.length);
  }, 60_000);

  it('reads the facts of every move, and only once', async () => {
    // This saves every game's position keys, as the page does when some are missing.
    await loadDejaVu();
    const first = await timed('loadGameFacts (first)', () => loadGameFacts());
    expect(first).toMatchObject({ unreadable: 0, missingKeys: 0 });
    expect(first.games).toHaveLength(GAMES);
    const again = await timed('loadGameFacts (again)', () => loadGameFacts());
    expect(again.games[0]).toBe(first.games[0]);
    await timed('peerReport', async () => peerReport(first.games));
    await timed('insight', async () => insight(first.games, 'errors', 'piece'));
  }, 60_000);

  it('finds the training priority and the week', async () => {
    await timed('loadPlan (first, names tactics)', () => loadPlan());
    const plan = await timed('loadPlan (again)', () => loadPlan());
    expect(plan === null || plan.priority.cost > 0).toBe(true);
    const week = await timed('loadWeek', () => loadWeek(GAMES * 60_000));
    expect(week.summary.games).toBe(GAMES);
  }, 60_000);

  it('counts puzzle themes and training sessions', async () => {
    const themes = await timed('themeCounts', () => themeCounts());
    expect(themes.size).toBeGreaterThan(0);
    // The first call fills the deja vu key cache (one replay of every game, in a worker in
    // the browser); later calls reuse it.
    await timed('sessionChoices (first, fills key cache)', () => sessionChoices());
    await timed('sessionChoices (cached keys)', () => sessionChoices());
  }, 60_000);

  it('every job of the worker gives something that can be copied to the page (D-320)', async () => {
    for (const name of Object.keys(JOBS) as Job[]) {
      const input = name === 'dejaVu' ? [{ filter: {}, minGames: 3 }] : [];
      const result = await timed(`job ${name}`, () => runJob(name, input));
      expect(structuredClone(result), name).toEqual(result);
    }
  }, 120_000);
});
