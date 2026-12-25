// Copies the Stockfish engine files from node_modules into public/engine,
// so Vite serves them as plain static files (a Worker needs a real URL).
// It also copies the font for the plain HTML pages in public/, which Vite doesn't build (D-490).
// Runs before dev and build. public/engine and public/fonts are git-ignored.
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

const fontsDir = join(outDir, '..', 'fonts');
mkdirSync(fontsDir, { recursive: true });
copyFileSync(
  require.resolve('@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2'),
  join(fontsDir, 'archivo.woff2'),
);
console.log('Copied Stockfish engine to public/engine and the font to public/fonts');
