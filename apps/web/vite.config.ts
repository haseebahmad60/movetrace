import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The same two headers as public/_headers, for the dev server.
// They turn on "cross-origin isolation", which multi-threaded Stockfish needs
// (it uses SharedArrayBuffer). See docs/learn/ and docs/glossary.md (COOP/COEP).
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  plugins: [react()],
  // The commit this build was made from, sent with error reports (D-200). Cloudflare sets it.
  define: { __RELEASE__: JSON.stringify(process.env.CF_PAGES_COMMIT_SHA ?? 'local') },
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
  preview: { headers: isolationHeaders, proxy: { '/api': 'http://localhost:3000' } },
});
