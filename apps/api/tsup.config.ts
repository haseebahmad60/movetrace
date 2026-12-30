import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts', 'src/vercel.ts', 'src/remind.ts'],
  format: ['esm'],
  target: 'node24',
  platform: 'node',
  clean: true,
  // packages/core is TypeScript source (see docs/decisions.md D-005),
  // so it must be bundled in instead of loaded from node_modules at runtime.
  noExternal: ['@movetrace/core'],
});
