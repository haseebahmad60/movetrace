# 61. Open without internet

Decisions D-280 and D-281. Read note 33 first.

## What it does

Open Movetrace once. From then on it opens without internet too. You can analyze games you already have, solve puzzles and look at every page. Importing games, syncing and the Lichess puzzles wait until you are online.

## How it works, step by step

1. When the page is loaded, `keepForOffline` registers `/sw.js`. This is a service worker, a script that the browser runs beside the page.
2. The worker is installed. It downloads every file of this version and saves them as one set, named after the version.
3. It checks that the page only names files from this set. Then it writes down when the set was complete.
4. It is activated. It keeps the two newest complete sets and deletes older ones.
5. From now on every request of the page passes through the worker:
   - `/api/...`: not touched.
   - `/assets/...`: the saved file, if there is one.
   - Everything else, also the page: the site first. The saved file only if the site can't be reached, or if the page gets no answer for 5 seconds (D-324).

## Files to read, in this order

1. `apps/web/src/offline.ts`
2. `apps/web/src/sw.ts`
3. `apps/web/vite.config.ts`: `serviceWorker`, which makes the file list
4. `apps/web/test/sw.test.ts`: two versions of a small site
5. `e2e/offline.spec.ts`: a real browser with the network turned off

The same worker shows the daily reminder. That part has its own note, 124.

## Behind the scenes

- **Why two rules?** `/assets/app-a1b2.js` never changes; new content gets a new name. So the saved copy is always right. The page is always called `/`, so its saved copy can be old.
- **Why keep the version before?** A tab can stay open for days. It asks for its old files after an update, and the site no longer has them (D-195).
- **Why does the engine still work?** Stockfish needs the COOP and COEP headers on the page. The saved answer includes its headers.
- **Where does the version come from?** It is a hash of all files. If nothing changed, the worker is the same and nothing is downloaded.

## Common mistakes

- Using the saved page first. It is faster, but every update then shows one visit late.
- Saving `/api` answers. The next person at the same computer could see them.
- Forgetting `Vary`. Our first try saved everything and still showed an error offline, because the saved script was looked up with other headers.
- Testing with the worker on everywhere. It answers requests before Playwright's `page.route` sees them, so only one test file turns it on.

## Try this

1. Run `pnpm --filter @movetrace/web build` and `preview`, open the page, and look at Application > Cache Storage in the developer tools.
2. Tick "Offline" under Network and reload.
3. Set `KEEP` to 1 and run `sw.test.ts`. Which test fails, and what would a player see?
4. Remove `ignoreVary` and run `e2e/offline.spec.ts`.
