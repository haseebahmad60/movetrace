import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Each test file starts its own PGlite (Postgres in WASM). Starting one takes a few
    // seconds, and several at once compete for CPU, so give setup more time.
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
