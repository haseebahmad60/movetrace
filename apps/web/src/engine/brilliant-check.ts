import { useSyncExternalStore } from 'react';
import { pliesFromPgn, positionHistories, type Game } from '@movetrace/core';
import { analysisTimes, brilliantTimes, db, type BrilliantMoves } from '../data/db';
import { scopedGamesNewestFirst } from '../data/scope';
import { reportError } from '../errors';
import { findBrilliant, secondBest } from './brilliant';
import { Engine } from './engine';
import { playerDone } from './player-first';
import { enginesSearching } from './work-clock';

/** Every save makes the open page count again, so the answers are saved in groups. */
const GROUP = 50;
/** But the first ones show soon. */
const FIRST_GROUP = 10;
/** How often to look if the other engines are done. */
const REST_MS = 1_000;
/** Failures in a row that end the check. */
const MAX_FAILURES = 2;

export interface BrilliantCheck {
  done: number;
  total: number;
}

let state: BrilliantCheck | null = null;
const listeners = new Set<() => void>();

function set(next: BrilliantCheck | null) {
  state = next;
  listeners.forEach((l) => l());
}

let running: Promise<void> | null = null;

/**
 * Looks for brilliant moves in games whose analysis didn't (D-645): analyzed before that
 * existed, on another device, or by the review. The Games page starts it. One engine, newest
 * games first, and it steps aside for the player and for every other search. What is left when
 * the page closes goes on at the next visit.
 */
export function checkBrilliant(createEngine?: () => Engine): Promise<void> {
  running ??= oneTab(() => check(createEngine))
    .catch((err: unknown) => reportError(err, 'Check for brilliant moves'))
    .finally(() => {
      running = null;
      set(null);
    });
  return running;
}

function oneTab(fn: () => Promise<void>): Promise<void> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return locks ? locks.request('movetrace-brilliant-check', fn) : fn();
}

async function openGames(): Promise<Game[]> {
  const [games, analyzed, looked] = await Promise.all([
    scopedGamesNewestFirst(),
    analysisTimes(),
    brilliantTimes(),
  ]);
  return games.filter(({ id }) => analyzed.has(id) && analyzed.get(id) !== looked.get(id));
}

async function check(createEngine = () => new Engine({ worksFor: 'background' })): Promise<void> {
  const games = await openGames();
  if (!games.length) return;
  set({ done: 0, total: games.length });
  /** Started for the first sacrifice, since most games have none. */
  let engine = null as Engine | null;
  let failures = 0;
  let group = FIRST_GROUP;
  let found: BrilliantMoves[] = [];
  const save = async () => {
    const rows = found;
    found = [];
    // Not for a game that was removed meanwhile.
    await db.transaction('rw', db.games, db.brilliants, async () => {
      const here = await db.games.bulkGet(rows.map((r) => r.gameId));
      await db.brilliants.bulkPut(rows.filter((_, i) => here[i]));
    });
  };
  try {
    for (const [i, game] of games.entries()) {
      while (enginesSearching() > 0) await new Promise((r) => setTimeout(r, REST_MS));
      await playerDone();
      try {
        const row = await look(game, () => (engine ??= createEngine()));
        if (row) found.push(row);
        failures = 0;
      } catch (err) {
        if (++failures >= MAX_FAILURES) throw err;
        reportError(err, 'Brilliant moves of a game');
        engine?.terminate();
        engine = null;
      }
      set({ done: i + 1, total: games.length });
      if (found.length < group) continue;
      await save();
      group = GROUP;
    }
  } finally {
    engine?.terminate();
    await save();
  }
}

async function look(game: Game, engine: () => Engine): Promise<BrilliantMoves | null> {
  const [analysis, review] = await Promise.all([
    db.analyses.get(game.id),
    db.gameReviews.get(game.id),
  ]);
  if (!analysis) return null;
  const { positions, analyzedAt } = analysis;
  const plies = pliesFromPgn(game.pgn);
  const row = { gameId: game.id, analyzedAt };
  // An analysis that doesn't fit its game has nothing to say, also at the next visit.
  if (positions.length !== plies.length + 1) return { ...row, plies: [], seconds: {} };
  const histories = positionHistories(plies);
  // A review has asked already. Its answers count, so that it goes on saying the same.
  const known = review?.analyzedAt === analyzedAt ? review.seconds : undefined;
  const found = await findBrilliant(plies, positions, async (i) =>
    known
      ? (known[i] ?? null)
      : secondBest(engine(), plies[i]!.fenBefore, positions[i]!, histories[i]),
  );
  return found && { ...row, ...found };
}

/** How far the check is, or null when none runs. */
export function useBrilliantCheck(): BrilliantCheck | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => state,
  );
}
