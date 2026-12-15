# Movetrace

[![CI](https://github.com/haseebahmad60/movetrace/actions/workflows/ci.yml/badge.svg)](https://github.com/haseebahmad60/movetrace/actions/workflows/ci.yml)

A chess training web app. It imports your Chess.com games, analyzes them with Stockfish in your browser, finds your blunders, mistakes and missed wins, and trains you on the mistakes you keep repeating. Its "deja vu" view shows the positions and pawn structures you reach again and again, and how you score in them.

Status: early development (Phase A of 4). See [docs/progress.md](docs/progress.md).

## Run it locally

Needs Node 24 and pnpm 11.

```sh
pnpm install
pnpm dev:web     # web app on http://localhost:5173
pnpm dev:api     # API on http://localhost:3000
pnpm check       # lint, format check, typecheck, tests
```

## Layout

- `packages/core`: shared chess logic (position keys, classifier, scheduler)
- `apps/web`: React + Vite app; Stockfish runs here in a Web Worker
- `apps/api`: Fastify API for accounts and sync
- `docs/`: plan, progress, decisions, learning notes, glossary

## License

GPL-3.0-or-later. Stockfish and chessground are GPL-3, so Movetrace is too.
