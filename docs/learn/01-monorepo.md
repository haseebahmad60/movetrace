# 01. The monorepo

## What it does

Movetrace is three programs in one Git repository:

- `packages/core`: pure chess logic (position keys, the mistake classifier, the puzzle scheduler). No React, no database, no network.
- `apps/web`: the React app that runs in the browser.
- `apps/api`: the Fastify server that stores accounts and progress.

The web app and the API both import from core. Putting all three in one repo, a "monorepo", means a change to core and the code that uses it land in the same commit. Nothing can get out of sync.

## How it works, step by step

1. `pnpm-workspace.yaml` lists the folders that hold packages: `apps/*` and `packages/*`. pnpm treats every folder in there with a `package.json` as a workspace package.
2. Each package has a name. Core is `@movetrace/core`. The `@movetrace/` part is a "scope", which is just a naming prefix so our names don't clash with packages on npm.
3. `apps/web/package.json` lists `"@movetrace/core": "workspace:*"`. The `workspace:` protocol tells pnpm "don't download this from npm, link the local folder".
4. `pnpm install` creates `apps/web/node_modules/@movetrace/core` as a link (a symlink, or a junction on Windows) pointing at `packages/core`. So `import { positionKey } from '@movetrace/core'` finds our own source.
5. `packages/core/package.json` has `"exports": { ".": "./src/index.ts" }`. That says what file you get when you import the package. It points at TypeScript source, not built JavaScript. Vite and tsup compile it as part of their own build (decision D-005).
6. The root `package.json` has scripts like `"test": "pnpm -r test"`. `-r` means recursive: run the `test` script in every workspace package that has one.

## Files to read, in this order

1. `pnpm-workspace.yaml`: the package list, plus two security settings (see D-007).
2. `package.json` (root): scripts and the shared dev tools (TypeScript, ESLint, Prettier, Vitest).
3. `packages/core/package.json`: the `exports` field.
4. `apps/web/package.json` and `apps/api/package.json`: the `workspace:*` dependency.
5. `packages/core/src/position-key.ts` and its test in `packages/core/test/`.
6. `apps/web/src/App.tsx`: the import of `positionKey` from `@movetrace/core`, proving the link works.

## Behind the scenes

pnpm stores every package version once, in a global store on disk, and links it into each project. That's why it's faster and uses less disk than npm. It's also strict: a package can only import what it lists in its own `package.json`. With npm, you can sometimes import a library you never listed because some other package pulled it in. That works on your laptop and then breaks later. pnpm stops that from happening.

`pnpm-lock.yaml` records the exact version of every package installed. Commit it. CI runs `pnpm install --frozen-lockfile`, which fails if the lockfile doesn't match `package.json`, so CI tests exactly what you tested.

## Common mistakes

- Importing core with a relative path like `../../packages/core/src/...`. It works but skips the package boundary. Always import `@movetrace/core`.
- Adding a dependency at the root when only one app needs it. Use `pnpm --filter @movetrace/web add some-lib` to add it to one package.
- Putting browser or Node-only code in core. Core must run everywhere: browser, Web Worker, Node, and later React Native. No `window`, no `fs`.
- Forgetting to commit `pnpm-lock.yaml`.

## Try this

1. Add a function `hello()` to `packages/core/src/index.ts` and call it from `apps/api/src/app.ts`. Run `pnpm typecheck`. Notice no build step was needed.
2. Run `pnpm --filter @movetrace/core test`. Then run `pnpm test`. What's the difference?
3. Remove `"@movetrace/core": "workspace:*"` from `apps/web/package.json`, run `pnpm install`, then `pnpm --filter @movetrace/web typecheck`. Read the error, then put it back.
