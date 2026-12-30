# 61. Open without internet

Decisions D-280, D-281 and D-622. Read note 33 first.

## What it does

Open Movetrace once. From then on it opens without internet too, and it never waits for a slow connection to start. You can analyze games you already have, solve puzzles and look at every page. Importing games, syncing and the Lichess puzzles wait until you are online.

## How it works, step by step

1. When the page is loaded, `keepForOffline` registers `/sw.js`. This is a service worker, a script that the browser runs beside the page.
2. The worker is installed. It downloads every file of this version and saves them as one set, named after the version.
3. It checks that the page only names files from this set. Then it writes down when the set was complete.
4. It is activated. It keeps the two newest complete sets and deletes older ones.
5. From now on every request of the page passes through the worker:
   - `/api/...`: not touched.
   - `/assets/...`: the saved file, if there is one.
   - The page itself, when you open the app: the saved one of the newest complete set (D-622). When you reload: the site first, and the saved one only if the site can't be reached or doesn't answer for 5 seconds (D-324).
   - Everything else: the site first, then the saved file.
6. At every start the browser asks the site for `/sw.js`. If it changed, steps 2 to 4 run for the new version. Then the header offers "Update ready" (`install/new-version.ts`).

## Files to read, in this order

1. `apps/web/src/offline.ts`
2. `apps/web/src/sw.ts`
3. `apps/web/vite.config.ts`: `serviceWorker`, which makes the file list
4. `apps/web/test/sw.test.ts`: two versions of a small site
5. `e2e/offline.spec.ts`: a real browser with the network turned off

The same worker shows the daily reminder. That part has its own note, 124.

## Behind the scenes

- **Can the saved copy be old?** `/assets/app-a1b2.js` can't: new content gets a new name. The page is always called `/`, so its copy can be one version behind. It still fits its files, because both come from the same set.
- **Why did the page ask the site first until December 30?** To be sure that nobody is stuck on an old version. It cost 1.8 seconds at every start on a slow connection. Now the header tells you about a new version, so asking first is no longer needed. Note 126 has the numbers.
- **Why keep the version before?** A tab can stay open for days. It asks for its old files after an update, and the site no longer has them (D-195).
- **Why does the engine still work?** Stockfish needs the COOP and COEP headers on the page. The saved answer includes its headers.
- **Where does the version come from?** It is a hash of all files. If nothing changed, the worker is the same and nothing is downloaded.

## Common mistakes

- Using the saved page first without telling the player about updates. An app that is never closed would stay old for weeks.
- Saving `/api` answers. The next person at the same computer could see them.
- Forgetting `Vary`. Our first try saved everything and still showed an error offline, because the saved script was looked up with other headers.
- Testing with the worker on everywhere. It answers requests before Playwright's `page.route` sees them, so only one test file turns it on.

## Try this

1. Run `pnpm --filter @movetrace/web build` and `preview`, open the page, and look at Application > Cache Storage in the developer tools.
2. Tick "Offline" under Network and reload.
3. Set `KEEP` to 1 and run `sw.test.ts`. Which test fails, and what would a player see?
4. Remove `ignoreVary` and run `e2e/offline.spec.ts`.
