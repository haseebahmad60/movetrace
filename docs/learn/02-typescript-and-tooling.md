# 02. TypeScript config, ESLint and Prettier

## What it does

Three tools check the code before it ever runs:

- **TypeScript** (`tsc`) checks types. It catches "you passed a string where a number was expected" before the code runs.
- **ESLint** catches suspicious patterns that are valid code but probably bugs, like an unused variable or a React hook called inside an `if`.
- **Prettier** formats the code (quotes, spacing, line breaks) so nobody argues about style and diffs only show real changes.

## How it works, step by step

1. `tsconfig.base.json` at the root holds the shared compiler options. Each package has its own small `tsconfig.json` that `extends` it and adds what's special to that package (for example, the web app adds the `DOM` types and JSX).
2. `pnpm typecheck` runs `tsc -p tsconfig.json` in each package. `noEmit: true` means tsc only checks; it never writes JavaScript. Vite and tsup do the actual compiling.
3. `pnpm lint` runs ESLint once from the root with `eslint.config.js`. That file says: use the recommended JS rules, the recommended TypeScript rules, and for files in `apps/web` also the React hooks rules.
4. `pnpm format:check` runs Prettier in check mode. `pnpm format` rewrites files.

## The strict options worth knowing

- `strict: true` turns on a group of checks. The big one is `strictNullChecks`: a value that might be `null` or `undefined` has to be checked before you use it.
- `noUncheckedIndexedAccess: true`: `array[0]` has type `T | undefined`, not `T`, because the array might be empty. It's annoying at first, but it's exactly the bug that crashes chess code ("the move list was empty").
- `verbatimModuleSyntax: true`: you must write `import type { X }` for imports that are only types. Then the compiler can delete them safely, and it's obvious which imports exist at runtime.
- `moduleResolution: "Bundler"`: resolve imports the way Vite and tsup do, so `import './position-key'` works without a `.js` extension.

## Files to read, in this order

1. `tsconfig.base.json`
2. `packages/core/tsconfig.json`, `apps/web/tsconfig.json`, `apps/api/tsconfig.json` (spot the differences)
3. `eslint.config.js`
4. `.prettierrc.json` and `.prettierignore`

## Behind the scenes

TypeScript types disappear when the code is compiled. At runtime it's plain JavaScript. That's why the API also uses Zod: TypeScript can't check data that arrives over the network at runtime, Zod can. You'll see Zod first in `apps/api/src/config.ts`, where it checks environment variables.

We use TypeScript 6.0 even though 7.0 is out. See decision D-006.

## Common mistakes

- Using `any` to make an error go away. It turns off checking for that value and everything it touches. Use `unknown` and narrow it, or fix the type.
- Using `!` (non-null assertion) to silence `noUncheckedIndexedAccess`. Sometimes it's right, but usually an `if` check is better.
- Fighting Prettier by hand. Just run `pnpm format`.

## Try this

1. In `packages/core/src/position-key.ts`, change `fields.slice(0, 4).join(' ')` to `fields[0] + fields[1]` and run `pnpm typecheck`. Why does it complain? (Hint: `noUncheckedIndexedAccess`.)
2. Add `const unused = 1;` to any file and run `pnpm lint`.
3. Mess up the indentation in a file, run `pnpm format:check`, then `pnpm format`.
