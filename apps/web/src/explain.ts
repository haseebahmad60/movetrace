import { lineMotifs, LINE_LENGTH, MOTIFS, type Motif } from '@movetrace/core';
import { db, type StoredMistake } from './db';
import { DEFAULT_DEPTH } from './engine/analyze';
import { Engine } from './engine/engine';
import { play } from './puzzles';
import { queueSync } from './sync';

/** One engine for explanations, created on first use and replaced if it breaks. */
let engine: Engine | null = null;
function explainEngine(): Engine {
  if (!engine || engine.dead) engine = new Engine();
  return engine;
}

/** A mistake has what the explanation needs: the best line and the refutation. */
export function hasLines(m: StoredMistake): boolean {
  return !!m.bestLine?.length && !!m.refutationLine?.length;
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
  if (!refutationLine?.length && !afterPlayed.isGameOver()) {
    refutationLine = (await e.analyze(afterPlayed.fen(), DEFAULT_DEPTH)).pv;
  }

  const found = new Set<Motif>(m.motifs);
  if (refutationLine?.length)
    lineMotifs(afterPlayed.fen(), refutationLine).forEach((x) => found.add(x));
  if (m.kind === 'missed_win' && bestLine.length)
    lineMotifs(m.fenBefore, bestLine).forEach((x) => found.add(x));
  const motifs = MOTIFS.filter((x) => found.has(x));
  const changed = motifs.length !== m.motifs.length;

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
