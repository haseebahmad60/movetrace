import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, transformWithOxc, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * The headers of the live site, from public/_headers. The preview server sends them too, so the
 * browser tests run under the same Content-Security-Policy as the players (D-452).
 */
const liveHeaders = Object.fromEntries(
  readFileSync(join(import.meta.dirname, 'public/_headers'), 'utf8')
    .split('\n')
    .filter((line) => /^\s+[\w-]+: /.test(line))
    .map((line) => {
      const [name = '', ...value] = line.trim().split(': ');
      return [name, value.join(': ')];
    })
    // http://localhost has no HTTPS to insist on.
    .filter(([name]) => name !== 'Strict-Transport-Security'),
);

// The same two isolation headers as public/_headers, for the dev server.
// They turn on "cross-origin isolation", which multi-threaded Stockfish needs
// (it uses SharedArrayBuffer). See docs/learn/ and docs/glossary.md (COOP/COEP).
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

/** Files from public/ that the app needs without internet. The rest is for search engines. */
const OFFLINE_PUBLIC = ['engine', 'sample', 'logo.svg', 'icons', 'manifest.webmanifest'];

/**
 * Writes /sw.js: src/sw.ts with the list of this build's files, and a version that changes
 * when any of them does (D-280).
 */
function serviceWorker(): Plugin {
  const root = import.meta.dirname;
  return {
    name: 'movetrace-service-worker',
    apply: 'build',
    enforce: 'post',
    async generateBundle(_, bundle) {
      const hash = createHash('sha256');
      const files = ['/'];
      for (const [name, file] of Object.entries(bundle).sort(([a], [b]) => (a < b ? -1 : 1))) {
        if (name.endsWith('.map')) continue;
        hash.update(name).update(file.type === 'asset' ? file.source : '');
        if (name !== 'index.html') files.push(`/${name}`);
      }
      const publicDir = join(root, 'public');
      for (const path of readdirSync(publicDir, { recursive: true, withFileTypes: true })) {
        const full = join(path.parentPath, path.name);
        const url = full.slice(publicDir.length + 1).replaceAll('\\', '/');
        if (!path.isFile() || !OFFLINE_PUBLIC.includes(url.split('/')[0]!)) continue;
        hash.update(url).update(readFileSync(full));
        files.push(`/${url}`);
      }
      const { code } = await transformWithOxc(
        readFileSync(join(root, 'src/sw.ts'), 'utf8'),
        'sw.ts',
      );
      hash.update(code);
      const version = hash.digest('hex').slice(0, 12);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: `const FILES = ${JSON.stringify(files)};\nconst VERSION = ${JSON.stringify(version)};\n${code}`,
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  // The commit this build was made from, sent with error reports (D-200). Cloudflare sets it.
  define: { __RELEASE__: JSON.stringify(process.env.CF_PAGES_COMMIT_SHA ?? 'local') },
  // Its own file per part, because the workers load some parts only when needed.
  worker: { format: 'es' },
  // Source maps turn "index-a1b2.js:1:4242" in a report back into a file and a line. The code
  // is public anyway, and browsers only fetch them with the developer tools open.
  build: {
    sourcemap: true,
    rolldownOptions: {
      output: {
        // React and Dexie change only when we update them. In a file of their own they stay in
        // the browser's cache after most updates of the app (D-276).
        codeSplitting: {
          groups: [
            {
              name: 'vendor',
              test: /node_modules[\\/](react|react-dom|scheduler|dexie)[\\/]/,
              priority: 2,
            },
            // The rest of the first screen stays one file, not thirty small ones.
            { name: 'app', tags: ['$initial'], priority: 1 },
          ],
        },
      },
    },
  },
  server: {
    headers: isolationHeaders,
    // /api/* goes to the local API, so the session cookie is same-site (decision D-018).
    proxy: { '/api': 'http://localhost:3000' },
  },
  preview: { headers: liveHeaders, proxy: { '/api': 'http://localhost:3000' } },
});
