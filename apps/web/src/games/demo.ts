import { pliesFromPgn, unpackPosition, type Game } from '@movetrace/core';
import { db, TACTIC_RULES, type GameAnalysis, type GameKeys, type StoredMistake } from '../data/db';
import { DEMO_ACCOUNT, DEMO_ID, type DemoFile } from './demo-file';
import { readAnalysis, storedMistakes } from '../engine/analyze';

/*
 * The demo (D-570): 150 games of one player, analyzed when the app was built, so Deja vu,
 * puzzles and stats have something to show right away. They are saved like imported games and
 * can be removed on Settings. They never go to a server account (D-571).
 */

const DAY = 86_400_000;
/** Give the page a moment after this many games, to say how far it is. */
const PART = 10;

export async function loadDemo(onProgress?: (done: number, total: number) => void): Promise<void> {
  const res = await fetch('/sample/demo.json');
  if (!res.ok) throw new Error(`The demo games could not be loaded (${res.status}).`);
  const { depth, games: packed } = (await res.json()) as DemoFile;

  const now = Date.now();
  // The newest game is from yesterday evening, whatever day it is.
  const newest = new Date(now - DAY).setHours(21, 0, 0, 0);
  const games: Game[] = [];
  const analyses: GameAnalysis[] = [];
  const gameKeys: GameKeys[] = [];
  const mistakes: StoredMistake[] = [];
  for (const [i, g] of packed.entries()) {
    const id = `${DEMO_ID}${i + 1}`;
    const game: Game = {
      id,
      platform: 'chesscom',
      platformGameId: id.slice('chesscom:'.length),
      account: DEMO_ACCOUNT,
      url: 'https://database.lichess.org/',
      pgn: g.pgn,
      playedAt: newest - g.ago * 1000,
      timeClass: 'rapid',
      timeControl: '600',
      color: g.color,
      result: g.result,
      opponent: g.opponent,
      playerRating: g.rating,
      opponentRating: g.opponentRating,
      openingEco: /\[ECO "(\w+)"\]/.exec(g.pgn)?.[1] ?? null,
    };
    const positions = g.positions.map(unpackPosition);
    const plies = pliesFromPgn(g.pgn);
    const read = readAnalysis(game, plies, { depth, positions });
    games.push(game);
    analyses.push({ gameId: game.id, depth, positions, analyzedAt: now, ms: 0, history: true });
    gameKeys.push({
      gameId: game.id,
      keys: read.keys,
      ...(read.byPly && {
        tactics: { analyzedAt: now, byPly: read.byPly, rules: TACTIC_RULES },
      }),
    });
    for (const m of storedMistakes(game, plies, positions)) {
      const goodMoves = g.good[m.ply];
      // A mistake that the file doesn't know is checked later (puzzle-check.ts).
      mistakes.push(goodMoves ? { ...m, goodMoves } : m);
    }
    if ((i + 1) % PART === 0) {
      onProgress?.(i + 1, packed.length);
      await new Promise((resolve) => setTimeout(resolve));
    }
  }

  // All at once, so the pages work their numbers out one time only.
  const tables = [db.accounts, db.games, db.analyses, db.gameKeys, db.mistakes];
  await db.transaction('rw', tables, async () => {
    await db.games.bulkPut(games);
    await db.analyses.bulkPut(analyses);
    await db.gameKeys.bulkPut(gameKeys);
    await db.mistakes.bulkPut(mistakes);
    await db.accounts.put({
      id: `chesscom:${DEMO_ACCOUNT}`,
      platform: 'chesscom',
      username: DEMO_ACCOUNT,
      lastImportedAt: now,
      sample: true,
    });
  });
}
