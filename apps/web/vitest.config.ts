import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // fake-indexeddb gives Dexie an in-memory IndexedDB in Node.
    setupFiles: ['fake-indexeddb/auto'],
    include: ['test/**/*.test.ts'],
  },
});
