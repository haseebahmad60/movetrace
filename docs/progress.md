# Progress

Updated at the end of every session. A new session starts by reading CLAUDE.md, then this file.

## Where we are

**Phase A: monorepo, CI, empty web app.** In progress (started Dec 15, 2026).

## Done

- Copied the plan to docs/plan.md.
- Wrote CLAUDE.md (working rules), this file, and docs/decisions.md.

## Phase A plan

Gate: the monorepo installs, CI is green on GitHub, and the empty web app builds into a folder Cloudflare Pages can serve with the COOP/COEP headers.

1. `git init`, `.gitignore`, GPL-3 `LICENSE`, `.nvmrc` (Node 24), `.editorconfig`.
2. pnpm workspace: root `package.json` and `pnpm-workspace.yaml` with apps/web, apps/api, packages/core.
3. Shared TypeScript config (`tsconfig.base.json`, strict mode), ESLint (flat config with typescript-eslint) and Prettier.
4. packages/core: a first real function (`positionKey`, FEN without move counters) with Vitest tests, so CI has something meaningful to run.
5. apps/web: React + Vite + TypeScript, an empty shell with header, footer (Buy me a coffee link placeholder) and a non-blue color theme. A `public/_headers` file with COOP/COEP for Cloudflare Pages.
6. apps/api: Fastify + Zod with one route, `GET /health`, and a Vitest test that calls it with `app.inject()`.
7. GitHub Actions workflow: install, lint, typecheck, test, build on every push and pull request.
8. Push to GitHub and get CI green.
9. Learn notes: 01-monorepo.md, 02-typescript-config.md, 03-ci.md. Start glossary.md and interview-questions.md.

## Next

Phase B: Chess.com import client with rate limiting, Dexie stores, Stockfish worker, mistake classifier, benchmark for the 100-games gate.

## Open questions and asks for Haseeb

Batched. Nothing below blocks the local work; I keep building while these wait.

1. **GitHub repo.** You're logged in to `gh` as haseebahmad60. May I create `haseebahmad60/movetrace` as a **public** repo and push to it? Public is needed for a free CI badge and a public demo, and fits GPL-3. (Creating a public repo can't really be undone, since forks and caches can copy it.)
2. **Cloudflare account** (for Pages). Needed to actually deploy the web app. Free tier. Only you can create it.
3. **Render and Neon accounts.** Not needed until Phase C/D. Free tiers.
4. **Your Chess.com username.** I'll use it as the test account for imports and the 100-games benchmark.
5. **Buy me a coffee URL.** If you don't have a page yet, I'll leave a placeholder.
6. **Name.** The plan left "project name and domain" open. I'm using "Movetrace". A custom domain costs money, so I'll use the free `*.pages.dev` address unless you say otherwise.
7. **Local Postgres.** Docker isn't installed. For tests I plan to use PGlite (real Postgres compiled to WASM, runs in-process, no install). For running the API locally against a real server, either install Docker Desktop, or we use a free Neon dev branch. Your choice, not needed until Phase C.

## Questions about the plan

- The plan's "who writes what" table says you write the core logic. Your brief says I implement everything. I followed the brief (D-001).
- Plan's CI section says "deploy on merge to main". Deploys need the Cloudflare/Render accounts, so in Phase A CI only checks; deploy steps come in Phase D.
