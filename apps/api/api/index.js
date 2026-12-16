// Vercel turns every file in api/ into a function. This one is the whole API:
// the build (tsup) bundles src/vercel.ts into dist/vercel.js. See decision D-031.
export { default } from '../dist/vercel.js';
