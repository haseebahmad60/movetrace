# Interview questions

Questions an interviewer could ask about this project, with short model answers that point to the real code. Grows with every feature. Say the answers in your own words; don't memorize them.

## Architecture

**Q: Why a monorepo instead of separate repos for the web app and API?**
The chess logic is shared by the web app, the API, the Web Worker and later a mobile app. In one repo, `packages/core` is linked into each app with `workspace:*`, so a change to core and the code using it land in one commit and CI tests them together. Separate repos would need publishing core to npm and keeping versions in sync. See `pnpm-workspace.yaml`, `apps/web/package.json`, and docs/learn/01-monorepo.md.

**Q: Why does packages/core export TypeScript source instead of built JavaScript?**
It removes a build step and a stale-`dist` class of bugs. The cost is that every consumer must compile TypeScript, which ours do (Vite and tsup). Decision D-005, and `packages/core/package.json` `exports`.

**Q: How is the API structured so it's testable?**
`buildApp()` in `apps/api/src/app.ts` creates the Fastify app without listening on a port. `server.ts` calls it and then `listen()`. Tests call `buildApp()` and use `app.inject()` to send fake requests, no network involved. See `apps/api/test/health.test.ts`.

## API design

**Q: How do you handle configuration and secrets?**
Environment variables, validated once at startup with a Zod schema in `apps/api/src/config.ts`. If something is missing or invalid, the server refuses to start with a clear error instead of failing later. Real values live in `.env` (git-ignored); only `.env.example` is committed.

## Testing

**Q: What did you test first, and why?**
`positionKey` in `packages/core`. It's pure (same input, same output, no I/O), so it's the easiest thing to test well, and the deja vu feature depends on it being exactly right. The tests cover the normal case, same position on different moves, side to move and castling rights mattering, odd whitespace, and invalid input. See `packages/core/test/position-key.test.ts`.

## Deployment and DevOps

**Q: What does your CI pipeline do?**
On every push and pull request: install with a frozen lockfile, lint, format check, typecheck, test, build. Any failure stops the job. See `.github/workflows/ci.yml` and docs/learn/03-ci.md.

**Q: Why `--frozen-lockfile` in CI?**
It makes the install fail if `package.json` and `pnpm-lock.yaml` disagree. So CI tests exactly the dependency versions that were committed, not whatever is newest today.

**Q: Why does the web app need special headers (COOP/COEP)?**
Multi-threaded Stockfish uses `SharedArrayBuffer`, which browsers only allow on "cross-origin isolated" pages, to defend against Spectre-style timing attacks. Those two headers turn isolation on. They're set in `apps/web/public/_headers` for Cloudflare Pages and in `apps/web/vite.config.ts` for the dev server.

## Trade-offs

**Q: Why TypeScript 6 when 7 is out?**
typescript-eslint doesn't support 7 yet, and type-aware lint rules were worth more than faster type checks. Decision D-006.

## What would you do differently

(Filled in as the project goes.)
