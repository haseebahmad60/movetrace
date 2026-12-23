import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { moveTestKey, type Spot } from '@movetrace/core';
import { db } from '../src/db';
import type { Engine } from '../src/engine/engine';
import { loadMoveTests, openTests, runMoveTests, type MoveTest } from '../src/move-tests';

const FEN = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/2P2N2/PP1P1PPP/RNBQK2R b KQkq - 0 4';
const test = (uci: string, win = 50): MoveTest => ({ fen: FEN, uci, win, color: 'black' });

/** Answers every position with the same score, White's view. */
function fakeEngine(cp: number) {
  const seen: string[] = [];
  let dead = false;
  const engine = {
    analyze: (fen: string) => {
      if (dead) return Promise.reject(new Error('stopped'));
      seen.push(fen);
      return Promise.resolve({ eval: { cp }, bestUci: null, pv: [] });
    },
    terminate: () => {
      dead = true;
    },
  };
  return { seen, create: () => engine as unknown as Engine };
}

describe('would the usual move be wrong here too? (D-241)', () => {
  beforeEach(() => db.settings.clear());

  it('asks once, keeps the answer, and says what is wrong for the side that moved', async () => {
    const better = fakeEngine(300); // White is winning: bad for Black
    const signal = new AbortController().signal;
    const all = await runMoveTests([test('g8f6')], signal, better.create);
    expect(all!.get(moveTestKey(test('g8f6')))).toBe(true);
    expect(await loadMoveTests()).toEqual(all);

    const level = await runMoveTests([test('d7d6')], signal, fakeEngine(0).create);
    expect([...level!.values()]).toEqual([true, false]);
  });

  it('does not count a slower win, or a move that is not legal here', async () => {
    const e = fakeEngine(-400); // Black still clearly winning
    const all = await runMoveTests(
      [test('g8f6', 99), test('a8a1')],
      new AbortController().signal,
      e.create,
    );
    expect([...all!.values()]).toEqual([false, false]);
    expect(e.seen).toHaveLength(1);
  });

  it('gives nothing back once the page was left', async () => {
    const leave = new AbortController();
    const run = runMoveTests([test('g8f6')], leave.signal, fakeEngine(0).create);
    leave.abort();
    expect(await run).toBeNull();
  });

  it('collects each open question once', () => {
    const t = { fen: FEN, uci: 'g8f6' };
    const visits = [{ test: t, win: 50 }, { test: t, win: 50 }, { win: 50 }];
    const spots = [{ color: 'black', visits }] as unknown as Spot[];
    expect(openTests(spots)).toEqual([test('g8f6')]);
  });
});
