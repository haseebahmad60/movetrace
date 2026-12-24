import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
import type { Game } from '@movetrace/core';
import { startDeepScan, stopDeepScan } from '../src/engine/deep';
import { analysisRunning, startAnalysis, stopAnalysis } from '../src/engine/run';

const analyzeGames = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('../src/engine/analyze', () => ({ analyzeGames }));
vi.mock('../src/engine/review', () => ({ analyzeDeep: () => new Promise(() => {}) }));

const game = { id: 'g' } as Game;
const soon = () => new Promise((r) => setTimeout(r, 30));

// Both use every engine the player allows, so together they ran twice as many as there is room for.
it('games wait for a running deep scan (D-442)', async () => {
  void startDeepScan(game);
  startAnalysis([game]);
  await soon();
  expect(analysisRunning()).toBe(true);
  expect(analyzeGames).not.toHaveBeenCalled();

  stopDeepScan();
  await vi.waitFor(() => expect(analyzeGames).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(analysisRunning()).toBe(false));
});

it('Stop ends the waiting too', async () => {
  void startDeepScan(game);
  startAnalysis([game]);
  await soon();
  stopAnalysis();
  await vi.waitFor(() => expect(analysisRunning()).toBe(false));
  stopDeepScan();
});
