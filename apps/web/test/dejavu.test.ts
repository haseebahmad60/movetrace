import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Game, SpotPosition } from '@movetrace/core';
import { applyImport, buildBackup, parseBackup } from '../src/settings/backup';
import { db, type StoredMistake } from '../src/data/db';
import { drillOf, loadDrills, saveDrillRound } from '../src/dejavu/drills';
import { drillPositions } from '../src/dejavu/useDrill';
import { saveLatestImport } from '../src/games/latest-import';
import {
  loadDejaVu,
  resetDejaVuCache,
  setKeysBatchTimeout,
  setKeysWorkerFactory,
  type KeysWorker,
} from '../src/dejavu/dejavu';
import { allSpots, dejaVuLines, loadDejaVuLists, loadImportNews } from '../src/dejavu/dejavu-lists';
import { dejaVuForPage } from '../src/dejavu/dejavu-load';
import { dataGeneration } from '../src/data/generation';
import { replayKeys } from '../src/data/keys';
import { resetSyncForTests } from '../src/account/sync';

type Mode = 'ok' | 'crash' | 'hang' | 'garbage';

/** A keys worker that replays for real, or breaks the way a browser worker can. */
class FakeKeysWorker implements KeysWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: ((e: MessageEvent) => void) | null = null;
  terminated = false;
  constructor(private readonly mode: Mode) {}
  postMessage(games: { id: string; pgn: string }[]) {
    setTimeout(() => {
      if (this.terminated) return;
      if (this.mode === 'crash') this.onerror?.({ message: 'out of memory' } as ErrorEvent);
      else if (this.mode === 'garbage') this.onmessage?.({ data: 'nonsense' } as MessageEvent);
      else if (this.mode === 'ok') this.onmessage?.({ data: replayKeys(games) } as MessageEvent);
    }, 1);
  }
  terminate() {
    this.terminated = true;
  }
}

/** Workers handed out in this order; then healthy ones. Records how many were made. */
function workers(...modes: Mode[]) {
  const made: FakeKeysWorker[] = [];
  const restore = setKeysWorkerFactory(() => {
    const w = new FakeKeysWorker(modes[made.length] ?? 'ok');
    made.push(w);
    return w;
  });
  return { made, restore };
}

const PGN_A = '1. e4 e5 2. Nf3 Nc6 *';
const PGN_B = '1. d4 d5 2. c4 e6 *';

function game(id: string, pgn = PGN_A): Game {
  return {
    id: `chesscom:${id}`,
    platform: 'chesscom',
    platformGameId: id,
    account: 'tester',
    url: `https://www.chess.com/game/live/${id}`,
    pgn,
    playedAt: 1_700_000_000_000 + Number(id),
    timeClass: 'rapid',
    timeControl: '600',
    color: 'white',
    result: 'win',
    opponent: 'someone',
    playerRating: 1500,
    opponentRating: 1500,
    openingEco: null,
  };
}

function mistake(gameId: string, ply: number, positionKey: string): StoredMistake {
  return {
    id: `${gameId}:${ply}`,
    gameId,
    ply,
    fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    positionKey,
    structureKey: 's',
    playedUci: 'e2e4',
    playedSan: 'e4',
    bestUci: 'd2d4',
    kind: 'blunder',
    drop: 30,
    winBefore: 50,
    winAfter: 20,
    phase: 'opening',
    clockSeconds: null,
    motifs: [],
  };
}

let restore: (() => void) | null = null;
beforeEach(async () => {
  resetSyncForTests();
  resetDejaVuCache();
  setKeysBatchTimeout(50);
  await db.delete();
  await db.open();
});
afterEach(() => {
  restore?.();
  restore = null;
  vi.restoreAllMocks();
});

describe('the lists of the Deja vu page (D-477, D-530)', () => {
  const ASK = { filter: {}, minGames: 3 };

  it('reads new games first, and asks again only when something changed', async () => {
    restore = workers().restore;
    // There is no Worker here, so the sums run on the page and say so.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const progress: [number, number][] = [];
    const load = (ask = ASK) =>
      dejaVuForPage(
        ask,
        (done, total) => progress.push([done, total]),
        () => true,
      );
    await db.games.put(game('1'));
    const first = await load();
    expect(first.games).toBe(1);
    expect(await load()).toBe(first);
    expect(progress).toEqual([[1, 1]]);
    // Another filter, and an answer of the engine (D-241).
    const second = await load({ ...ASK, minGames: 5 });
    expect(second).not.toBe(first);
    await db.settings.put({ key: 'moveTests', value: { 'some position|e2e4': true } });
    expect(await load({ ...ASK, minGames: 5 })).not.toBe(second);
    expect(progress).toHaveLength(1);
    await db.games.put(game('2', PGN_B));
    expect((await load()).games).toBe(2);
    expect(progress).toHaveLength(2);
  });

  it('counts the games of the filter, and knows the opening of every game', async () => {
    restore = workers().restore;
    const blitz = { ...game('2', PGN_B), timeClass: 'blitz' as const };
    await db.games.bulkPut([game('1'), blitz]);
    const lists = await loadDejaVuLists({ filter: { timeClass: 'blitz' }, minGames: 3 });
    expect(lists.games).toBe(1);
    expect([...lists.openingOf.keys()]).toEqual(['chesscom:1', 'chesscom:2']);
    expect(lists).toMatchObject({ skippedGames: 0, linked: null, news: null });
  });
});

describe('deja vu cache invalidation (D-061)', () => {
  it('leaves lost endgames out once an analysis says so (D-086)', async () => {
    restore = workers().restore;
    // A rook ending with even material.
    const pgn = `[SetUp "1"]\n[FEN "4k3/r4ppp/8/8/8/8/R4PPP/6K1 w - - 0 1"]\n\n1. Kf1 Ke7 *`;
    await db.games.put(game('1', pgn));
    expect((await loadDejaVu()).games[0]!.lostPlies!.size).toBe(0);
    await db.analyses.put({
      gameId: 'chesscom:1',
      depth: 14,
      positions: [
        { eval: { cp: -100 }, bestUci: null },
        { eval: { cp: -600 }, bestUci: null },
        { eval: { cp: -600 }, bestUci: null },
      ],
      analyzedAt: 1,
      ms: 1,
    });
    expect([...(await loadDejaVu()).games[0]!.lostPlies!]).toEqual([1]);
  });

  it('notices a game whose PGN changed while the game count stayed the same', async () => {
    restore = workers().restore;
    await db.games.bulkPut([game('1'), game('2')]);
    const first = await loadDejaVu();
    expect(first.games.find((g) => g.id === 'chesscom:1')!.fens[1]).toContain('4P3');

    const b = await buildBackup();
    b.games = b.games.map((g) => (g.id === 'chesscom:1' ? { ...g, pgn: PGN_B } : g));
    await applyImport(b, 'replace');
    expect(await db.games.count()).toBe(2);

    const second = await loadDejaVu();
    expect(second).not.toBe(first);
    const fens = second.games.find((g) => g.id === 'chesscom:1')!.fens;
    // The second position is after 1. d4 now, not 1. e4.
    expect(fens[1]).toContain('3P4');
  });

  it('notices a changed mistake while the mistake count stayed the same', async () => {
    restore = workers().restore;
    await db.games.put(game('1'));
    await db.mistakes.put(mistake('chesscom:1', 2, 'old-key'));
    const before = dataGeneration();
    const first = await loadDejaVu();
    await db.mistakes.put(mistake('chesscom:1', 2, 'new-key'));
    expect(dataGeneration()).toBeGreaterThan(before);
    const second = await loadDejaVu();
    expect(second.mistakeKeys[0]!.positions).toBe('white|new-key');
    expect(first.mistakeKeys[0]!.positions).toBe('white|old-key');
  });

  it('notices a reanalysis that finds the same number of mistakes in other positions', async () => {
    restore = workers().restore;
    await db.games.put(game('1'));
    await db.mistakes.bulkPut([mistake('chesscom:1', 2, 'a'), mistake('chesscom:1', 4, 'b')]);
    await loadDejaVu();
    await db.transaction('rw', db.mistakes, async () => {
      await db.mistakes.where('gameId').equals('chesscom:1').delete();
      await db.mistakes.bulkPut([mistake('chesscom:1', 6, 'c'), mistake('chesscom:1', 8, 'd')]);
    });
    const again = await loadDejaVu();
    expect(again.mistakeKeys.map((m) => m.positions).sort()).toEqual(['white|c', 'white|d']);
  });

  it('keeps the cached result while nothing changes', async () => {
    const w = workers();
    restore = w.restore;
    await db.games.put(game('1'));
    const first = await loadDejaVu();
    expect(await loadDejaVu()).toBe(first);
    expect(w.made).toHaveLength(1);
  });
});

describe('the keys worker fails safely (D-061)', () => {
  it('replaces a crashed worker and finishes', async () => {
    const w = workers('crash');
    restore = w.restore;
    await db.games.bulkPut([game('1'), game('2')]);
    const data = await loadDejaVu();
    expect(data.skippedGames).toBe(0);
    expect(w.made).toHaveLength(2);
    expect(w.made[0]!.terminated).toBe(true);
    expect(await db.gameKeys.count()).toBe(2);
  });

  it('gives up on a batch after two failures without caching it, and tries again later', async () => {
    const w = workers('hang', 'garbage');
    restore = w.restore;
    await db.games.bulkPut([game('1'), game('2')]);
    const data = await loadDejaVu();
    expect(data.skippedGames).toBe(2);
    expect(data.games).toHaveLength(2);
    expect(await db.gameKeys.count()).toBe(0);
    // Next time (after any change), the games are read again.
    await db.games.put(game('3'));
    const next = await loadDejaVu();
    expect(next.skippedGames).toBe(0);
    expect(await db.gameKeys.count()).toBe(3);
  });

  it('a malformed PGN gives that game no positions instead of failing the rest', () => {
    const keys = replayKeys([
      { id: 'a', pgn: PGN_A },
      { id: 'b', pgn: '1. e4 Qxh7 2. nonsense' },
    ]);
    expect(keys[0]!.keys.length).toBeGreaterThan(0);
    expect(keys[1]).toEqual({ gameId: 'b', keys: [] });
  });

  it('a game from a set-up position has its keys too, from chess.js (D-632)', () => {
    const fen = '4k3/4p3/8/8/8/8/4P3/4K3 w - - 0 1';
    const pgn = `[SetUp "1"]\n[FEN "${fen}"]\n\n1. e4 e5 *`;
    expect(replayKeys([{ id: 'a', pgn }])[0]!.keys).toEqual([
      '4k3/4p3/8/8/8/8/4P3/4K3 w - -',
      '4k3/4p3/8/8/4P3/8/8/4K3 b - -',
    ]);
  });
});

describe('what positions cost, and news after an import (D-130, D-133)', () => {
  // The Blackburne Shilling trap: 4. Nxe5 loses, 4. Nxd4 is fine.
  const TRAP = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 *';
  const GOOD = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxd4 exd4 *';

  async function add(id: string, pgn: string) {
    await db.games.put(game(id, pgn));
    const cps = pgn === TRAP ? [0, 0, 0, 0, 0, 0, 60, -200, -200] : [0, 0, 0, 0, 0, 0, 60, 60, 60];
    await db.analyses.put({
      gameId: `chesscom:${id}`,
      depth: 14,
      positions: cps.map((cp, i) => ({ eval: { cp }, bestUci: i === 6 ? 'f3d4' : null })),
      analyzedAt: 1,
      ms: 1,
    });
  }

  it('ranks the position where points were lost first, with the habit and the better move', async () => {
    restore = workers().restore;
    for (const id of ['1', '2']) await add(id, TRAP);
    await add('3', GOOD);
    await db.games.put(game('4', TRAP));
    const { all, games, analyzed } = await dejaVuLines(await loadDejaVu(), {});
    expect([games, analyzed]).toEqual([4, 3]);
    const { lead } = all.positions[0]!;
    expect(lead).toMatchObject({ ply: 6, games: 4, analyzed: 3, slips: 2, bestUci: 'f3d4' });
    expect(lead.habit?.san).toBe('Nxe5');
    // Two slips from 55.5% to 32.4%.
    expect(lead.cost).toBeCloseTo(0.46, 1);
    // Move 4 is the opening, so the other phases have nothing.
    const { opening, middlegame, endgame } = await dejaVuLines(await loadDejaVu(), {});
    expect(opening.positions).toEqual(all.positions);
    expect([...middlegame.positions, ...endgame.positions]).toEqual([]);
    const black = await dejaVuLines(await loadDejaVu(), { color: 'black' });
    expect(black.all.positions).toEqual([]);
  });

  it('leaves small slips of the first moves out, and still opens a link to one (D-657)', async () => {
    restore = workers().restore;
    for (const id of ['1', '2', '3']) {
      await add(id, TRAP);
      const analysis = (await db.analyses.get(`chesscom:${id}`))!;
      // 60 to -60 is 11 points of win chance.
      for (const p of analysis.positions) if (p.eval.cp === -200) p.eval = { cp: -60 };
      await db.analyses.put(analysis);
    }
    const ask = { filter: {}, minGames: 3 };
    const lists = await loadDejaVuLists(ask);
    expect(lists.all.positions.filter((l) => l.lead.slips)).toEqual([]);
    const spot = (await allSpots((await loadDejaVu()).games)).find((s) => s.slips)!;
    const linked = await loadDejaVuLists({ ...ask, drill: spot.key });
    expect(linked.linked).toMatchObject({ key: spot.key, slips: 3 });
  });

  it('groups later mistakes of analyzed games by tactic, for each phase (D-659)', async () => {
    restore = workers().restore;
    for (const id of ['1', '2', '3']) await add(id, GOOD);
    await db.games.put(game('4', GOOD));
    await db.mistakes.bulkPut(
      ['1', '2', '3', '4'].map((id) => ({
        ...mistake(`chesscom:${id}`, 30, 'k'),
        phase: 'middlegame' as const,
        motifs: ['fork' as const],
      })),
    );
    const { all, opening, middlegame } = await dejaVuLines(await loadDejaVu(), {});
    expect(all.kinds).toMatchObject([{ motif: 'fork', games: 3, count: 3 }]);
    expect(middlegame.kinds).toEqual(all.kinds);
    expect(opening.kinds).toEqual([]);
  });

  it('says whether a new game repeated the mistake, and nothing on the first import', async () => {
    restore = workers().restore;
    await add('1', TRAP);
    await saveLatestImport(new Set());
    expect(await loadImportNews(await loadDejaVu())).toBeNull();

    const before = new Set(await db.games.toCollection().primaryKeys());
    await add('2', TRAP);
    await saveLatestImport(before, 5);
    const again = await loadImportNews(await loadDejaVu());
    expect(again).toMatchObject({ at: 5, games: 1, analyzed: 1 });
    expect(again!.news.map((n) => n.verdict)).toEqual(['again']);

    // An import that brings nothing keeps the last news.
    await saveLatestImport(new Set(await db.games.toCollection().primaryKeys()), 9);
    expect((await loadImportNews(await loadDejaVu()))!.at).toBe(5);
  });
});

describe('drills (D-132)', () => {
  const KEY = 'white|rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -';
  const SPOT = { key: KEY, positions: [{ key: KEY }] };

  it('counts rounds saved at the same moment, and changes no puzzle attempts', async () => {
    await Promise.all([saveDrillRound(SPOT, true, 3), saveDrillRound(SPOT, true, 3)]);
    expect((await loadDrills())[KEY]).toMatchObject({ clean: 2, rounds: 2, doneAt: null });
    expect(await db.attempts.count()).toBe(0);
  });

  it('keeps counting when new games put another position first', async () => {
    await saveDrillRound(SPOT, true, 3);
    const moved = { key: 'white|new', positions: [{ key: 'white|new' }, { key: KEY }] };
    expect(drillOf(await loadDrills(), moved)).toMatchObject({ clean: 1 });
    expect(await saveDrillRound(moved, true, 3)).toMatchObject({ clean: 2, rounds: 2 });
  });

  it('asks one position for each answer (D-640)', () => {
    const at = (key: string, bestUci: string | null) => ({ key, bestUci }) as SpotPosition;
    const positions = [at('a', 'f3d4'), at('b', 'f3d4'), at('c', null), at('d', 'c2c3')];
    expect(drillPositions({ positions }).map((p) => p.key)).toEqual(['a', 'd']);
  });

  it('travels in a backup, but the latest import does not', async () => {
    await saveDrillRound(SPOT, true, 3, 1000);
    await db.settings.put({ key: 'latestImport', value: { at: 1, ids: ['chesscom:1'] } });
    const text = JSON.stringify(await buildBackup());
    expect(text).not.toContain('latestImport');
    const { backup } = await parseBackup(text);
    await db.settings.clear();
    await applyImport(backup, 'add');
    expect((await loadDrills())[KEY]).toMatchObject({ clean: 1, lastAt: 1000 });
  });

  it('rejects a damaged drill in a backup', async () => {
    const b = await buildBackup();
    b.settings.push({ key: 'drills', value: { [KEY]: { clean: 99, rounds: 1, lastAt: 1 } } });
    await expect(parseBackup(JSON.stringify(b))).rejects.toThrow(/drill/);
  });
});
