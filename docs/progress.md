# Progress

Updated at the end of every session. A new session starts by reading CLAUDE.md, then this file.

## Where we are

**Phase A: done (Dec 15, 2026), except the live deploy.** Phase B starting.

Phase A gate check:

- Monorepo installs: yes.
- CI green: yes, https://github.com/haseebahmad60/movetrace/actions
- Empty web app deployable: the build output (`apps/web/dist`) includes `_headers` with COOP/COEP, and `vite preview` shows `crossOriginIsolated = yes`. The actual Cloudflare Pages deploy waits on Haseeb's Cloudflare account. That doesn't block Phase B, so Phase B goes ahead.

## Done

- Copied the plan to docs/plan.md.
- CLAUDE.md (working rules), this file, docs/decisions.md (D-001 to D-009).
- pnpm monorepo: packages/core (positionKey + tests), apps/web (React shell, non-blue theme, footer link), apps/api (Fastify, /health, config validation + tests).
- ESLint, Prettier, strict TypeScript, GitHub Actions CI.
- Public repo https://github.com/haseebahmad60/movetrace (approved by Haseeb Dec 15).
- Learn notes 01 to 03, glossary, interview questions, README with CI badge.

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

## Phase B: done (Dec 16, 2026)

Gate passed: **100 rapid games analyzed in 12.6 minutes** (limit 15) in headless Chromium on Haseeb's 4-core laptop, 3 engine workers, depth 14. Run with `apps/web/scripts/benchmark.mjs`.

Notes on the benchmark:

- Chess.com's bot protection blocks headless Chrome, so the benchmark replays the account's archives from local files (`CHESSCOM_DIR`). A normal browser imports directly. The archives were downloaded once with curl, slowly, one request at a time.
- The live mistake counter during the run was wrong (a race between workers, now fixed in `analyze.ts`). A 12-game rerun found 14 mistakes, about 1.2 per game.
- 12.6 minutes is close to the limit. Ideas if a slower laptop fails it: use all cores instead of cores minus one, or depth 13.

Built in Phase B: win probability, classifier, PGN and clock parsing, Chess.com import with rate limiting, phase, motifs, structureKey, findMistakes, UCI parsing (84 core tests); engine pool, Dexie database, Import, Games and Mistakes pages. Decisions D-010 to D-015, learn notes 04 to 07.

## Next: Phase C

1. Puzzles (core): build from blunders, mistakes and missed wins, weight by drop. Shuffled order with no two from the same game within 10, and grouped by game. Accept any move that keeps the result.
2. Spaced repetition scheduler (core), retire after repeated success.
3. Puzzle page with chessground (non-blue board theme).
4. Deja vu (core + web): repeated positions and pawn structures with record.
5. API: Drizzle schema (plan's tables plus puzzle_attempts), migrations, auth (argon2, sessions, httpOnly cookies, CSRF check), sync routes. Tests with PGlite.
6. Web: sign up / log in, sync queue, settings page with Buy me a coffee link.

## Answered

- GitHub: public repo approved and created.
- Chess.com test username: `haseebatchess`.
- Buy me a coffee: no page yet, placeholder in `apps/web/src/links.ts`.
- Hosting: free `pages.dev` address; Neon dev branch for local API work (D-008).

## Open asks for Haseeb

1. **Create the free accounts yourself** (sign-up needs your email, password and verification, so I can't do it): Cloudflare first, then Neon and Render. When done, tell me, and I'll walk you through connecting them. Never paste passwords or API keys in chat; I'll tell you where to put them.
2. **Buy me a coffee URL**, whenever you make the page.

## Questions about the plan

- The plan's "who writes what" table says you write the core logic. Your brief says I implement everything. I followed the brief (D-001).
- Plan's CI section says "deploy on merge to main". Deploys need the Cloudflare/Render accounts, so in Phase A CI only checks; deploy steps come in Phase D.
