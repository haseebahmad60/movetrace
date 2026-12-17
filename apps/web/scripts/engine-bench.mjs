// Engine-count benchmark (Phase D): how fast do 1, 2 and 3 Stockfish workers analyze the
// same positions on this machine? Runs the real engine files in a headless Chromium.
// Build and preview the app first:
//   pnpm --filter @movetrace/web build && pnpm --filter @movetrace/web preview
// then:
//   node apps/web/scripts/engine-bench.mjs [depth=14] [games=4] [url]
// The positions come from a fixed set of legal random games, so every run sees the same work.
/* global Worker -- used inside page.evaluate, which runs in the browser */
import { cpus } from 'node:os';
import { chromium } from '@playwright/test';
import { Chess } from 'chess.js';

const [depth = '14', games = '4', url = 'http://localhost:4173/'] = process.argv.slice(2);

/** A few legal games from a fixed seed: every position of each, like a real analysis. */
function positions() {
  let seed = 11;
  const out = [];
  for (let g = 0; g < Number(games); g++) {
    const chess = new Chess();
    for (let i = 0; i < 60 && !chess.isGameOver(); i++) {
      out.push(chess.fen());
      const moves = chess.moves();
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      chess.move(moves[seed % moves.length]);
    }
  }
  return out;
}

const fens = positions();
// PW_CHANNEL=msedge uses the installed Edge when Playwright's own Chromium is not downloaded.
const browser = await chromium.launch(
  process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {},
);
const page = await browser.newPage();
await page.goto(url);
const cores = await page.evaluate(() => navigator.hardwareConcurrency);
// The CPU name goes into the output, so a result can't be put on the wrong machine later.
console.log(`cpu: ${cpus()[0]?.model.trim() ?? 'unknown'}`);
console.log(`cores (logical): ${cores} · positions: ${fens.length} · depth ${depth}`);

for (const workers of [1, 2, 3]) {
  const ms = await page.evaluate(
    async ({ fens, workers, depth }) => {
      const start = (w) =>
        new Promise((resolve) => {
          w.onmessage = (e) => e.data === 'readyok' && resolve();
          w.postMessage('uci');
          w.postMessage('isready');
        });
      const analyze = (w, fen) =>
        new Promise((resolve) => {
          w.onmessage = (e) => String(e.data).startsWith('bestmove') && resolve();
          w.postMessage('ucinewgame');
          w.postMessage(`position fen ${fen}`);
          w.postMessage(`go depth ${depth}`);
        });
      const pool = Array.from(
        { length: workers },
        () => new Worker('/engine/stockfish-19-lite-single.js'),
      );
      await Promise.all(pool.map(start));
      const queue = [...fens];
      const t = performance.now();
      await Promise.all(
        pool.map(async (w) => {
          while (queue.length) await analyze(w, queue.shift());
        }),
      );
      const elapsed = performance.now() - t;
      pool.forEach((w) => w.terminate());
      return elapsed;
    },
    { fens, workers, depth: Number(depth) },
  );
  console.log(
    `${workers} worker${workers > 1 ? 's' : ''}: ${(ms / 1000).toFixed(1)} s · ${((fens.length / ms) * 1000).toFixed(1)} positions/s`,
  );
}
await browser.close();
