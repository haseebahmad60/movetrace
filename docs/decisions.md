# Decisions

One entry per technical decision: what we chose, why, and what else we looked at. Newest at the bottom. Numbers never change, so other notes can point to them.

---

## D-001: Claude writes all the code

**Chose:** Claude implements everything, including the core logic (classifier, position keys, scheduler, auth).
**Why:** Haseeb's brief for this build says "I want you to do all the implementation" and that he will study the code afterwards. The plan's "Who writes what" table assumed he would write the core himself. The brief is newer, so it wins.
**Considered:** Following the plan's split. That would block progress on his exam schedule.
**What this changes:** The plan's CLAUDE.md rule "never write files in packages/core/src/analysis without being asked" is dropped. To make up for it, every core module gets a learn note in docs/learn/ so he can study it in detail.

## D-002: Project lives in D:\MoveTrace

**Chose:** D:\MoveTrace as the repo root.
**Why:** It's the folder Haseeb set up and pointed me to. The plan mentions D:\Projects\chess-trainer only as an example. The important part (D drive, not C) is the same.

## D-003: Plain pnpm workspaces, no Turborepo or Nx

**Chose:** Root scripts like `pnpm -r test` that run each package's script in turn.
**Why:** Three packages don't need a build orchestrator. Fewer tools means fewer things to learn and debug.
**Considered:** Turborepo (caching and parallel runs; worth it at maybe 10+ packages), Nx (much heavier).

## D-004: Node.js 24 LTS

**Chose:** Node 24, pinned in `.nvmrc` and `package.json` `engines`, and used in CI.
**Why:** It's the current LTS line and already installed on Haseeb's laptop (v24.14). Render supports it.
**Considered:** Node 22 (older LTS, no benefit for a new project).

## D-005: packages/core is shared as TypeScript source, not pre-built

**Chose:** packages/core's `package.json` points straight at `src/index.ts`. The web app (Vite) and the API's bundler compile it as part of their own build.
**Why:** No separate build step for core, no stale `dist/` folder, and "go to definition" in VS Code lands on the real source.
**Considered:** Building core with `tsc` into `dist/` first. That's the classic library approach, but it adds a watch process during development and a build-order problem in CI.
**Trade-off:** Every app that uses core must be able to compile TypeScript. All of ours can (Vite for web, tsup/tsx for the API).

## D-006: TypeScript 6.0, not 7.0

**Chose:** TypeScript `~6.0.3`.
**Why:** TypeScript 7 is the new compiler rewritten in Go. It's the "latest" on npm, but typescript-eslint (our linter's TypeScript support) only supports up to 6.0 so far. TS 6 has the same language features we need.
**Considered:** TS 7 without type-aware linting. Faster type checks, but we'd lose lint rules. Revisit when typescript-eslint supports 7.

## D-007: Accept new package versions with pnpm's "minimum release age" exclusions

**What happened:** pnpm 11 waits a few days before installing brand-new package versions. This protects against a hijacked package being published and installed before anyone notices. A few of our dependencies (vite 8.4.4, typescript-eslint 8.76.0) were newer than that window, so pnpm listed them under `minimumReleaseAgeExclude` in pnpm-workspace.yaml.
**Chose:** Keep the exclusions for now. Once those versions are older than the window, the list can be deleted.
**Also:** `allowBuilds: esbuild: true`. pnpm doesn't run packages' install scripts unless you allow them. esbuild needs its script to fetch its native binary, and tsup uses esbuild.

## D-008: Free hosting addresses and a Neon dev branch

**Chose:** Web on the free `*.pages.dev` address. For running the API locally, a free Neon "dev" branch of the database instead of Docker. Tests use PGlite (Postgres compiled to WASM, runs inside the test process).
**Why:** Haseeb asked for the recommended option. A custom domain costs money and adds nothing for a demo. A Neon branch needs no install, and is the same Postgres version as production. PGlite makes tests run anywhere, including CI, with no database server.
**Considered:** Docker Desktop with a local Postgres (closest to production, but a big install on a laptop that's short on C: space; the plan still lists Docker as a Phase D learning goal for the API image).

## D-009: API is bundled with tsup

**Chose:** `tsup` bundles apps/api/src/server.ts (and packages/core, see D-005) into one `dist/server.js`. In development, `tsx watch` runs the TypeScript directly.
**Why:** Node can't run our TypeScript workspace package directly in production. Bundling solves it in one step.
**Considered:** Running `tsx` in production (works, but slower start and an extra runtime dependency).
