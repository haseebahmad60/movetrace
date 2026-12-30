# 123. Share a game to the app

Decision D-613. Read note 120 (install as an app) first.

## What it does

You finish a game on Chess.com, choose Share, and pick Movetrace. The review of that game opens. On an iPhone or in Firefox you paste the link on the Games page instead.

## How it works, step by step

1. `manifest.webmanifest` has a `share_target`. When Android or Windows installs the app, it reads this and adds Movetrace to the share list.
2. A share opens `/?shared-title=...&shared-text=...&shared-url=...`. Android always puts a link into the text, so we join all three.
3. `takeShared` runs before the first page is drawn. `gameIdIn` finds the game's number, and the address becomes `#/open?game=186351176784`.
4. `OpenGamePage` calls `findGame`. It looks in the browser's database first.
5. If the game is missing, it waits for an import that may be running, looks again, and then imports the newest games.
6. The review opens in place of the page in between, so Back doesn't return to it.

## Files to read, in order

1. `apps/web/public/manifest.webmanifest`: `share_target`
2. `packages/core/src/chesscom.ts`: `gameIdIn`
3. `apps/web/src/games/shared.ts`
4. `apps/web/src/games/open-game.ts`: `findGame`
5. `apps/web/src/games/OpenGamePage.tsx` and `OpenByLink.tsx`
6. `apps/web/test/open-game.test.ts` and `e2e/share.spec.ts`

## Behind the scenes

- **One game has many addresses.** Chess.com writes `/game/live/7`, `/live/game/7`, `/analysis/game/live/7/review` and more. The expression looks for the word "game" before the number. A player called `anna1234567` has digits in the address too, but no "game".
- **The shared text stays here.** What stands behind the "?" normally goes to the server. The service worker asks for `/` without it.
- **Text from outside is never trusted.** React writes it as text, so `<b>` stays `<b>`. We show at most 300 characters.

## Common mistakes

- Reading only the `url` field. On Android it is empty.
- Starting an import while another one runs. `startImport` does nothing then. So `findGame` waits for `importIdle`.
- Changing the manifest and testing at once. A phone reads the new manifest of an installed app only after some time. To test, remove the app and install it again.

## Try this

1. Open `http://localhost:4173/?shared-text=hello`. Which page opens, and what happened to the address?
2. Add a kind of link to the table in `chesscom.test.ts` that you think Chess.com uses. Does it pass?
