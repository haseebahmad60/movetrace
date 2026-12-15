// Copies the Stockfish engine files from node_modules into public/engine,
// so Vite serves them as plain static files (a Worker needs a real URL).
// Runs before dev and build. public/engine is git-ignored.
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const binDir = join(dirname(require.resolve('stockfish/package.json')), 'bin');
const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'engine');
mkdirSync(outDir, { recursive: true });

for (const file of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
  copyFileSync(join(binDir, file), join(outDir, file));
}
console.log('Copied Stockfish engine to public/engine');
