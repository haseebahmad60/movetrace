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
  server: {
    headers: isolationHeaders,
    // /api/* goes to the local API, so the session cookie is same-site (decision D-018).
    proxy: { '/api': 'http://localhost:3000' },
  },
  preview: { headers: isolationHeaders, proxy: { '/api': 'http://localhost:3000' } },
});
