# Movetrace

[![CI](https://github.com/haseebahmad60/movetrace/actions/workflows/ci.yml/badge.svg)](https://github.com/haseebahmad60/movetrace/actions/workflows/ci.yml)

A chess training web app. It imports your Chess.com games, analyzes them with Stockfish in your browser, finds your blunders, mistakes and missed wins, and trains you on the mistakes you keep repeating. Its "deja vu" view shows the positions and pawn structures you reach again and again, and how you score in them.

![Movetrace: the sample games open in Deja vu, a repeated mistake is drilled on the board, and a puzzle from one of the games is solved](docs/demo.gif)

Status: live at https://movetrace-54w.pages.dev. No Chess.com account needed to try it: press **Try it with sample games** on the first page. See [docs/progress.md](docs/progress.md) for what's done and what's next.

## What it does

1. **Import** games from one or more Chess.com accounts, filtered by time control and date. Requests go one at a time, so Chess.com's rate limits are respected. If you want, new games come and get analyzed by themselves each time you open the app.
2. **Analyze** every position with Stockfish (compiled to WebAssembly) in a pool of Web Workers, on your own device: a quick look everywhere, and a close one around every move that changes your win chance. A move is a mistake when it drops your win chance by 20 points, a blunder at 30, and a missed win when you throw away a winning position. Positions that are already decided are skipped.
3. **Explain** each mistake with the engine's own line: what the reply wins, what the better move does, replayable move by move. Tactics (hanging piece, fork, missed mate, back rank, pin, skewer, discovered attack, removing the defender, deflection, missed free piece) are named only when the line proves them, also when a quiet move sets them up. Every mistake is also tagged with the game phase and your clock time.
   **Game review**: the story of the game, a comment on every move, opening names, accuracy per phase, time per move, both engine lines playable on the board, and "Learn from your mistakes", which asks you to find the better move. Opening names come from [chess-openings](https://github.com/lichess-org/chess-openings) (CC0).
4. **Puzzles** are made from your own mistakes, weighted by how bad and how recent they are. Shuffled (never two from the same game within 10 puzzles) or grouped by game. Puzzles from winning positions continue with the engine replying: a forced mate runs to the mate, a crushing position goes up to 5 moves, a good one 2 (one length rule, D-057). Each move is judged against the position it was played in. Mistakes in positions you keep reaching come up twice as often. Spaced repetition brings each one back after 1 day, 3 days, then longer, and retires it after 4 solved reviews in a row. Due reviews come before new puzzles. A wrong move gets a reason, and every finished puzzle an explanation with both lines to click through. Any move that is about as good as the best one is accepted, not only the engine's first choice (D-190).
5. **Deja vu** finds the mistakes you repeat in the same or nearly the same position and ranks them by the points they cost you. It covers all your games a few minutes after an import, because the engine first checks only the positions that come back. It shows the moves you usually play there, how each one scored, the better move and why yours is wrong. Buttons narrow positions and pawn structures down to the opening, middlegame or endgame. You can drill a position against Stockfish, and after each import it says whether you played it right this time.
   **Openings** shows the opening mistakes you repeat, each with a drill, your results per opening, and an explorer with your own games, Lichess players and masters.
   **Win it back** puts you back into games that you were winning and didn't win, and Stockfish defends. Stay winning for 10 moves, or give mate. The home page offers one a day.
   **Training sessions**: daily review, your top tactical weakness, recent mistakes, time pressure, deja vu and blunder recovery, each with a summary and a suggestion at the end.
   **Lichess puzzles** for your weak spots, when your own mistakes are too few: 20,665 puzzles by theme and level from the [Lichess open database](https://database.lichess.org/#puzzles) (CC0). They give no XP, so your own mistakes stay first.
6. **Progress**: "Are you improving?" is answered from your rating, next to how far luck alone would move it (checked on 3.4 million Lichess games, [the numbers](docs/progress-review.md)). Below it, what changed in your moves: accuracy, blunders, opening, endgame, time trouble and tactics, per time control and at the same engine depth. **Insights** answers questions like "do I err more when low on time?", with filters. **Tutor** says what to work on, by comparing you with the players you met and with Lichess players at about your level (averages from the [Lichess open database](https://database.lichess.org), CC0). Also XP for every puzzle, levels, a daily goal with a streak, and 13 achievements. All of it is computed from your puzzle history.
7. **Accounts** are optional. With one, your mistakes and puzzle progress sync to the server by themselves, a few seconds after each change and again when you come back online, and come back on another device. A sync item leaves the browser's queue only after the server confirms it stored it. Every puzzle attempt is logged.
8. **Your data**: export everything as a versioned JSON backup and import it on another browser. Import shows what it would add and never overwrites without asking. Light and dark themes; works on phones.

## Architecture

```mermaid
%%{init: {'theme': 'neutral'}}%%
flowchart LR
  subgraph Browser
    UI[React pages]
    W[Stockfish workers<br/>WASM, one per core]
    IDB[(IndexedDB<br/>Dexie)]
    Core[packages/core<br/>classifier, puzzles,<br/>scheduler, deja vu]
    UI --> Core
    UI <--> W
    UI <--> IDB
  end
  CC[Chess.com<br/>public API]
  subgraph Cloudflare Pages
    Static[static files<br/>+ COOP/COEP headers]
    Fn[Pages Function<br/>/api proxy]
  end
  subgraph Vercel
    API[Fastify API<br/>one function<br/>auth, sync, stats]
  end
  PG[(Neon<br/>PostgreSQL)]
  UI -- games JSON --> CC
  Browser -- loads app --> Static
  UI -- /api/* same site --> Fn
  Fn -- x-client-ip + secret --> API
  API -- Drizzle --> PG
```

The heavy work (engine analysis) runs in the browser, so the server stays small and free to host. The server only stores what must follow the user between devices: mistakes, puzzle reviews and attempts.

- `packages/core`: pure TypeScript chess logic with no browser or server code, used by both apps. Most unit tests live here.
- `apps/web`: React + Vite. Stockfish runs in Web Workers. Data lives in IndexedDB first and syncs through a queue, so a dropped connection loses nothing and a service worker keeps the app's files, so it also opens without internet (D-280).
- `apps/api`: Fastify + Zod + Drizzle on PostgreSQL. Session cookies (httpOnly, SameSite=Lax), argon2 password hashes, an Origin check against CSRF, rate limits.
- `apps/web/functions`: a Cloudflare Pages Function that forwards `/api/*` to the API on Vercel, so the browser only ever talks to one site and the session cookie stays first-party.

Every design choice and the alternatives are in [docs/decisions.md](docs/decisions.md).

## Try the demo

Live: https://movetrace-54w.pages.dev

The quick way is the one in the picture above: press **Try it with sample games** on the first page. It loads 150 games of one player that are already analyzed, and opens Deja vu with the mistakes this player repeats. The names are changed. The games are from the [open Lichess database](https://database.lichess.org) (CC0).

With games of your own:

1. On **Import**, type a Chess.com username (try `haseebatchess`) and press **Import all games**. "Only some time controls or dates" gets fewer.
2. On **Games**, set the number to 10 and press **Analyze 10 games**. Each game takes 5 to 20 seconds, depending on your CPU. You can use the other pages meanwhile.
3. **Puzzles** asks for the moves you missed: drag a piece, or type the move. **Mistakes** lists everything the engine found, with filters.
4. **Deja vu** needs more games. Import 100 or more: the moves you repeat are checked in all of them, also in the ones you have not analyzed.
5. On **Settings**, create an account to sync your progress. Open the app in another browser, log in, and your puzzles come back.

The engine needs a recent desktop browser. A laptop works best; phones are slow at analysis.

## Run it locally

Needs Node 24 and pnpm 11. No database install needed: the API can use PGlite, a Postgres that runs inside Node.

```sh
pnpm install
cp apps/api/.env.example apps/api/.env   # then set DATABASE_URL=pglite://.pglite
pnpm dev:api     # API on http://localhost:3000
pnpm dev:web     # web app on http://localhost:5173 (proxies /api to the API)
```

With Docker you can run the API against a real PostgreSQL instead: `docker compose up --build`.

### Tests

```sh
pnpm check       # lint, format check, typecheck, unit and API tests
pnpm e2e         # Playwright end-to-end tests (first time: pnpm exec playwright install chromium)
```

The end-to-end tests build the web app, start the API on an in-memory database, and drive Chromium through import, analysis, a puzzle, sign up and sync. Chess.com blocks headless browsers, so the tests answer its API from a saved month of games.

## Deploying

- **Database**: Neon. Copy the connection string.
- **API**: Vercel, as one function (decision D-031). Root directory `apps/api`; `apps/api/vercel.json` sets the build. Set `DATABASE_URL`, `COOKIE_SECURE=true`, `ALLOWED_ORIGINS` (the pages.dev address) and `PROXY_SECRET`, plus the three `GOOGLE_*` variables for Google sign-in and `SENTRY_DSN` for error reports (D-200). Migrations run when a new instance starts. `render.yaml` and the Dockerfile are kept for running the API as a normal server (Render, Docker), but the live API is on Vercel.
- **Web**: Cloudflare Pages. Root directory `apps/web`, build command `pnpm build`, output `dist`. Variables: `NODE_VERSION=24`, `API_ORIGIN` (the Vercel address) and `PROXY_SECRET` (the same value as on the API).

Both deploy from GitHub: a push to `main` redeploys the web app and the API.

Step by step, with the reasons, in [docs/learn/14-deployment.md](docs/learn/14-deployment.md).

## Documentation

- [docs/plan.md](docs/plan.md): the original plan
- [docs/progress.md](docs/progress.md): what's done and what's next
- [docs/decisions.md](docs/decisions.md): every technical decision, with alternatives
- [docs/learn/](docs/learn/): one note per feature, in study order
- [docs/glossary.md](docs/glossary.md) and [docs/interview-questions.md](docs/interview-questions.md)
- [docs/final-summary.md](docs/final-summary.md): how it all fits together

## Support

If Movetrace helps you, there's a Buy me a coffee link in the app's footer.

## License

GPL-3.0-or-later. Stockfish and chessground are GPL-3, so Movetrace is too.
