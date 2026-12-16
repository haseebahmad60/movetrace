# 23. Mobile layout, accessibility, dark theme and backups

Phase 4 of the Dec 2026 brief. Decisions D-045, D-046 and D-047.

## What it does

- On a phone or a narrow window, the page list hides behind a **Menu** button.
- **Keyboard and screen readers**: a "Skip to content" link, labeled tables, rows you can reach with Tab, live messages for import and sync.
- **Dark theme** in Settings (or follow your device).
- **Backup**: export everything as one JSON file; import it on another browser. Import shows what would change first and never overwrites without asking.
- **Where your data lives**: Settings says what syncs to your account and what stays in this browser.
- **Honest accuracy**: the Games table says the numbers come from Stockfish 19 lite at depth 14, in your browser, and that Chess.com's will differ.

## How it works, step by step

1. **Menu.** `App.tsx` keeps `menuOpen` in state. The Menu button has `aria-expanded` and `aria-controls="site-nav"`. CSS (`@media (max-width: 76rem)`) hides `.nav` unless it has the `open` class.
2. **Theme.** `theme.ts`: `initTheme()` runs before React renders and sets `data-theme="light"` or `"dark"` on `<html>`. `styles.css` defines every color as a variable in `:root`, and `:root[data-theme='dark']` overrides them.
3. **Export.** `buildBackup()` in `backup.ts` reads every table and adds `format`, `version` and `exportedAt`. `downloadBackup()` turns it into a Blob and clicks a temporary link.
4. **Import.** `parseBackup(text)` checks the JSON, the format, the version, and each row's required fields (`SHAPES`). `planImport()` counts new and existing rows per table without writing. `applyImport(backup, mode)` writes in one Dexie transaction and queues new games, attempts and reviews for sync.
5. **Board clicks.** `Board.tsx` listens for `mousedown` and `touchstart` in the capture phase (before chessground) and clears chessground's cached board position, so a moved board still gets the right squares.

## Files to read, in this order

1. `apps/web/src/backup.ts` and `apps/web/test/backup.test.ts`
2. `apps/web/src/components/Backup.tsx`
3. `apps/web/src/theme.ts`, then the top of `apps/web/src/styles.css`
4. `apps/web/src/App.tsx` (menu and skip link)
5. `apps/web/src/components/Board.tsx` (the `remeasure` comment)
6. `e2e/pages.spec.ts` (the backup round trip)

## Behind the scenes

- Why localStorage for the theme? IndexedDB is asynchronous, so the page would first paint light and then switch. localStorage can be read synchronously before the first paint.
- Why does import check fields by hand? A damaged or edited file could put a game without a PGN into the database and break pages later. Checking every row first means a bad file changes nothing.
- Why capture phase for the board? Events go down the DOM tree (capture) before they come back up (bubble). Listening on the wrapper in the capture phase runs our code before chessground's own handler on the inner board.

## Common mistakes

- Hard-coding a color in CSS. It will look wrong in dark mode. Use a variable.
- Giving two elements on one page `role="status"`. Tests that look up "the status" become ambiguous; use `aria-live` on the extra ones.
- Clicking a board by coordinates right after the page changes. Wait until the page you want is the one on screen (see the URL wait in `e2e/train.spec.ts`).

## Try this

- Add an "Export only puzzle progress" button that leaves out games and analyses.
- Add a backup `version: 2` that includes the deja vu cache, and make `parseBackup` read both versions.
- Change the dark palette's accent and check the contrast of button text with a contrast checker.
