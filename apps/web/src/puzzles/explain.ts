import {
  LINE_LENGTH,
  lineMotifs,
  MOTIFS,
  puzzleFromMistake,
  renewMistakeMotifs,
  type Motif,
  type Puzzle,
} from '@movetrace/core';
import { db, type StoredMistake } from '../data/db';
import { DEFAULT_DEPTH } from '../engine/settings';
import { Engine } from '../engine/engine';
import { goodMovesFor } from '../engine/good-moves';
import { startFromGames } from './puzzle-queue';
import { play } from './puzzles';
import { queueSync } from '../account/sync';
import { reportError } from '../errors';

/** One engine for explanations, created on first use and replaced if it breaks. */
let engine: Engine | null = null;
function explainEngine(): Engine {
  if (!engine || engine.dead) engine = new Engine({ worksFor: 'player' });
  return engine;
}

/** For tests: use a given engine (a fake worker) instead of Stockfish. */
export function setExplainEngine(e: Engine | null) {
  engine = e;
}

/** A mistake has what the explanation needs: the best line and the refutation. */
export function hasLines(m: StoredMistake): boolean {
  return !!m.bestLine?.length && (!!m.refutationLine?.length || !!m.drawnBy);
}

/**
 * Mistakes found before Dec 2026 (or restored from the server on a new device) have no
 * engine lines. This runs Stockfish on the two positions, at the analysis depth, and saves
 * the lines on the mistake. It also adds any line tactics the lines prove (tactics.ts),
 * and queues the game for sync so the server gets the new tags.
 *
 * The best line always starts with the stored best move: if today's search prefers
 * another move, the line is searched from the position after the stored one instead, so
 * the explanation matches the puzzle's answer.
 */
export async function ensureLines(m: StoredMistake): Promise<StoredMistake> {
  if (hasLines(m)) return m;
  const e = explainEngine();
  const afterPlayed = play(m.fenBefore, m.playedUci);
  let bestLine = m.bestLine;
  if (!bestLine?.length) {
    const r = await e.analyze(m.fenBefore, DEFAULT_DEPTH);
    if (r.pv[0] === m.bestUci) bestLine = r.pv;
    else {
      const after = play(m.fenBefore, m.bestUci);
      const cont = after.isGameOver() ? [] : (await e.analyze(after.fen(), DEFAULT_DEPTH)).pv;
      bestLine = [m.bestUci, ...cont].slice(0, LINE_LENGTH);
    }
  }
  let refutationLine = m.refutationLine;
  if (!refutationLine?.length && !m.drawnBy && !afterPlayed.isGameOver()) {
    refutationLine = (await e.analyze(afterPlayed.fen(), DEFAULT_DEPTH)).pv;
  }

  const found = new Set<Motif>(m.motifs);
  if (refutationLine?.length)
    lineMotifs(afterPlayed.fen(), refutationLine).forEach((x) => found.add(x));
  if (m.kind === 'missed_win' && bestLine.length)
    lineMotifs(m.fenBefore, bestLine).forEach((x) => found.add(x));
  // The labels that need these lines as proof (D-500, D-502).
  const motifs = renewMistakeMotifs(
    { ...m, bestLine, refutationLine, motifs: MOTIFS.filter((x) => found.has(x)) },
    (await db.games.get(m.gameId))?.pgn,
  );
  const changed = motifs.join() !== MOTIFS.filter((x) => m.motifs.includes(x)).join();

  const updated: StoredMistake = {
    ...m,
    bestLine,
    ...(refutationLine?.length ? { refutationLine } : {}),
    motifs,
  };
  await db.transaction('rw', db.mistakes, db.syncQueue, async () => {
    await db.mistakes.put(updated);
    if (changed) await queueSync('game', { gameId: m.gameId });
  });
  return updated;
}

/**
 * True while a puzzle lacks something only the engine can tell: its line, or whether it has a
 * clear answer (D-550). Most have both since their game was analyzed.
 */
export const needsEngine = (p: Puzzle) => !p.line.length || p.goodMoves === undefined;

async function ensureGoodMoves(m: StoredMistake): Promise<StoredMistake> {
  if (m.goodMoves !== undefined) return m;
  const goodMoves = await goodMovesFor(explainEngine(), m);
  await db.mistakes.update(m.id, { goodMoves });
  await queueSync('game', { gameId: m.gameId });
  return { ...m, goodMoves };
}

/**
 * A puzzle with the engine's line it needs to play out in full (D-170), and its number of good moves. Mistakes synced
 * from another device, or found before lines were kept, have none, so their length is only
 * a guess until this has run. The line is saved, so it is searched once per mistake.
 * If the engine fails, the puzzle still works, with that guess.
 */
export async function preparePuzzle(p: Puzzle): Promise<Puzzle> {
  if (!needsEngine(p)) return p;
  try {
    const saved = await db.mistakes.get(p.id);
    if (saved) {
      const m = await ensureGoodMoves(saved);
      const [full, game, usual] = await Promise.all([
        ensureLines(m),
        db.games.get(m.gameId),
        startFromGames(),
      ]);
      const built = puzzleFromMistake(full, game?.playerRating ?? null, usual.rating);
      return { ...built, weight: p.weight, dejaVu: p.dejaVu, tried: p.tried };
    }
  } catch (err) {
    reportError(err, 'Puzzle with lines');
  }
  return { ...p, line: p.line.length ? p.line : [p.solutionUci] };
}
