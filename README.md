# Movetrace

[![CI](https://github.com/haseebahmad60/movetrace/actions/workflows/ci.yml/badge.svg)](https://github.com/haseebahmad60/movetrace/actions/workflows/ci.yml)

Movetrace finds the mistakes in your own Chess.com games, turns them into puzzles, and brings them back on a schedule until you get them right. Free, with no limit.

Its "Deja vu" view shows the mistakes you repeat, in the positions you reach again and again. Stockfish runs in your browser, and without an account everything stays there. With one, your puzzles, your progress and what the engine found follow you to every device.

![Movetrace: the sample games open in Deja vu, a repeated mistake is drilled on the board, and a puzzle from one of the games is solved](docs/demo.gif)

Status: live at https://movetrace-54w.pages.dev. No Chess.com account needed to try it: press **Try it with sample games** on the first page. See [docs/progress.md](docs/progress.md) for what's done and what's next.

## What's technically interesting

- **The chess engine runs in your browser.** Stockfish, compiled to WebAssembly, runs in a pool of Web Workers, one game per worker. A quick search looks at every position, and a deeper one only where your win chance changes. So a full analysis costs the server nothing. [How](docs/learn/06-stockfish-worker.md)
- **Local first, with a sync queue.** Everything is saved in IndexedDB before anything is sent, so the app also works offline, and you can [install it](docs/learn/120-install-as-an-app.md) on a computer or phone. A change leaves the queue only after the server names it as saved. When two devices disagree about a puzzle, version numbers settle it, not clocks. [Sync in pictures](docs/learn/118-sync-in-pictures.md)
- **Your own mistakes on a schedule.** A move is a mistake when your win chance drops by 20 points. It becomes a puzzle, newest games first. Solved or not, it returns under Repeats after 1 day, 3 days, then later and later, until you solved it 4 times in a row. [How](docs/learn/08-puzzles-and-spaced-repetition.md)
- **Finding what you repeat, without analyzing every game.** Positions are looked up by key, and the engine checks only those that two or more of your games share. For one player that was 1,346 of 64,286 positions. [How](docs/learn/100-deja-vu-for-all-your-games.md)
- **Checked, not assumed.** A stronger engine judged 750 of the app's verdicts on real games: 96% of the mistakes it reports are real, and it misses about 1 in 5. [The numbers](docs/accuracy-check.md)
- **Tests that attack the app.** Password guessing, forged requests and probing are replayed against the API on a real Postgres that runs inside Node. [How](docs/learn/93-security.md)

The ten decisions behind the design, with what each one costs: [docs/top-decisions.md](docs/top-decisions.md).

## Who built it

The idea, the priorities and the testing on real games are by Haseeb Ahmad, a software engineering student. Nearly all of the code and these docs were written by Claude Code, an AI coding tool, working from those priorities. The commits say so.

## What it does

1. **Import** games from one or more Chess.com accounts. Requests go one at a time, to respect Chess.com's limits. If you want, new games come by themselves when you open the app.
2. **Analyze** them on your own device. A drop of 20 points in win chance is a mistake, 30 a blunder, and throwing away a winning position is a missed win. Positions that are already decided are skipped.
3. **Explain** each mistake with the engine's own line, which you can replay on the board. A tactic such as a fork or a pin is named only when that line proves it.
4. **Review** a game: its story, a comment on every move, accuracy per phase, time per move, and "Learn from your mistakes", which asks you to find the better move.
5. **Puzzles** from your own mistakes, on a schedule. Any move that is about as good as the best one counts. After a wrong move you read why, and at the end you see both lines.
6. **Deja vu** ranks the mistakes you repeat in the same or nearly the same position, and groups later ones by tactic. You can drill each one against Stockfish, and after an import it says whether you played it right this time.
7. **Openings** has your results, the mistakes you repeat, and an explorer with your games, Lichess players and masters.
8. **Win it back** puts you back into games you were winning and didn't win.
9. **Progress** answers "Are you improving?" from your rating, next to how far luck alone would move it. Insights and Tutor compare you with your opponents and with Lichess players of about your level.
10. **Lichess puzzles** for a weak spot, when your own mistakes are too few.
11. **An account is optional.** With one, mistakes, puzzle progress and engine results follow you to other devices. The moves stay in the browser, and a new device gets them from Chess.com.

It also has levels, a daily goal, one reminder a day if you want it, a dark theme and a phone layout.

Data from Lichess: [opening names](https://github.com/lichess-org/chess-openings), [20,665 puzzles](https://database.lichess.org/#puzzles) and [averages by level](https://database.lichess.org), all CC0.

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
    Remind[Hourly function<br/>daily reminders]
  end
  PG[(Neon<br/>PostgreSQL)]
  UI -- games JSON --> CC
  Browser -- loads app --> Static
  UI -- /api/* same site --> Fn
  Fn -- x-client-ip + secret --> API
  API -- Drizzle --> PG
  Remind -- puzzles due? --> PG
  Remind -- reminder --> Push[the browser's maker<br/>passes it on to<br/>the closed app]
```

The heavy work (engine analysis) runs in the browser, so the server stays small and free to host. The server only stores what must follow the user between devices: mistakes, puzzle reviews and attempts.

- `packages/core`: pure TypeScript chess logic with no browser or server code, used by both apps. Most unit tests live here.
- `apps/web`: React + Vite. Stockfish runs in Web Workers. Data lives in IndexedDB first and syncs through a queue, so a dropped connection loses nothing. A service worker keeps the app's files, so it also opens without internet. The code is in one folder per feature (`puzzles`, `review`, `dejavu` and so on).
- `apps/api`: Fastify + Zod + Drizzle on PostgreSQL. Session cookies (httpOnly, SameSite=Lax), argon2 password hashes, an Origin check against CSRF, rate limits.
- `apps/web/functions`: a Cloudflare Pages Function that forwards `/api/*` to the API on Vercel, so the browser only ever talks to one site and the session cookie stays first-party.

## Try the demo

Live: https://movetrace-54w.pages.dev

The quick way is the one in the picture above: press **Try it with sample games** on the first page. It loads 150 games of one player that are already analyzed, and opens Deja vu with the mistakes this player repeats. The names are changed. The games are from the [open Lichess database](https://database.lichess.org) (CC0).

With games of your own:

1. On **Import**, type a Chess.com username (try `haseebatchess`) and press **Import all games**. "Only some time controls or dates" gets fewer.
2. On **Games**, set the number to 10 and press **Analyze 10 games**. Each game takes 5 to 20 seconds, depending on your CPU. You can use the other pages meanwhile.
3. **Puzzles** asks for the moves you missed: drag a piece, or type the move. **Mistakes** lists everything the engine found, with filters.
4. **Deja vu** needs more games. Import 100 or more: the moves you repeat are checked in all of them, also in the ones you have not analyzed.
5. On **Settings**, create an account to sync your progress. Open the app in another browser, log in, and your puzzles come back. One press on "Import your games" gets the rest.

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
- **API**: Vercel, as one function, and a second one that Vercel starts once an hour for the reminders. Root directory `apps/api`; `apps/api/vercel.json` sets the build. Set `DATABASE_URL`, `COOKIE_SECURE=true`, `ALLOWED_ORIGINS` (the pages.dev address) and `PROXY_SECRET`, plus the three `GOOGLE_*` variables for Google sign-in and `SENTRY_DSN` for error reports. Set `DATABASE_URL` and `PROXY_SECRET` for production only. The last step of the build runs the database migrations. If one fails, the old version stays live. `render.yaml` and the Dockerfile are kept for running the API as a normal server (Render, Docker), but the live API is on Vercel.
- **Web**: Cloudflare Pages. Root directory `apps/web`, build command `pnpm build`, output `dist`. Variables: `NODE_VERSION=24`, `API_ORIGIN` (the Vercel address) and `PROXY_SECRET` (the same value as on the API).

Both deploy from GitHub: a push to `main` redeploys the web app and the API.

Step by step, with the reasons, in [docs/learn/14-deployment.md](docs/learn/14-deployment.md).

## Documentation

Start with these three:

- [docs/final-summary.md](docs/final-summary.md): how it all fits together
- [docs/top-decisions.md](docs/top-decisions.md): the ten decisions that shaped it
- [docs/learn/118-sync-in-pictures.md](docs/learn/118-sync-in-pictures.md): sync, drawn

To look things up: [progress](docs/progress.md) (what is done and what's next), [all decisions](docs/decisions.md), [one note per feature](docs/learn/), [glossary](docs/glossary.md), [interview questions](docs/interview-questions.md), [the original plan](docs/plan.md), and [old plans and reviews](docs/archive/).

## License

GPL-3.0-or-later. Stockfish and chessground are GPL-3, so Movetrace is too.
