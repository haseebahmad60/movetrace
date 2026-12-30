# 95. The menu and the Back button

Decisions D-472 and D-473. This replaces the menu part of note 23.

Since D-572 the menu has four pages and More, not five groups. See note 114. What this note says about the bar on a phone and the back button still holds. Since D-624 Back first closes what is open, and since D-625 a phone on its side has its menu at the top. See note 127.

## What it does

- The five groups (Home, Games, Training, Stats, Settings) are always on the screen. On a phone they are a bar at the bottom, on a laptop a row at the top. The pages of the group you are in stand beside them.
- Nothing in the menu moves when you go to another page.
- Back brings a page back as you left it: the same place, and the same number of rows. A reload does that too.

## The menu, step by step

1. `GROUPS` in `nav.ts` is the list of groups and their pages. The menu and the marked link come from it.
2. `SiteNav` in `SiteHeader.tsx` draws two lists of links. A group's link goes to its first page.
3. CSS puts them in place. Up to 48rem `.nav-groups` is fixed to the bottom of the screen with five equal columns. `env(safe-area-inset-bottom)` keeps it above the line that iPhones show there.
4. `aria-current="page"` marks the page for a screen reader, and the gold dots mark it for the eyes.

They are links and not buttons. So a middle click opens a new tab, a long press on a phone shows the usual menu, and there is no code for any of that.

## Back, step by step

The browser normally remembers how far you scrolled. Here it can't. The page is drawn by React after the address changes, and it is short until the data is read. So `visits.ts` does it:

1. `rememberVisits` runs once at the start and turns the browser's own attempt off (`history.scrollRestoration = 'manual'`).
2. Each step in the history gets a name, a random id in `history.state`.
3. While you scroll, the place is written down under that name.
4. When the address changes, `arrive` looks for a name. If there is none, this is a new step: name it and start at the top. If there is one, you came back.
5. `returnTo` scrolls to the old place. If the page is still too short, a `ResizeObserver` calls again each time it grows. It stops after 5 seconds, or as soon as you scroll yourself.
6. `useKept` is a `useState` that also saves its value under that name. The Games page keeps the number of rows with it, otherwise row 400 would not be there to scroll to.
7. On `pagehide` everything goes to `sessionStorage`, so a reload finds it.

## Files to read, in this order

1. `apps/web/src/ui/nav.ts`: `GROUPS`, `groupOf`, `replaceParams`
2. `apps/web/src/ui/SiteHeader.tsx`: `SiteNav`
3. `apps/web/src/ui/site-header.css`
4. `apps/web/src/ui/visits.ts`
5. `apps/web/src/games/GamesPage.tsx`: `useKept`
6. `e2e/moving.spec.ts`

## Behind the scenes

- **`history.state`** is a small object that the browser stores with each step of the history. It comes back with Back and with Forward. It can't be big, so only the name is in it.
- **A filter is not a step.** `replaceParams` changes the address of the step you are on. Back then leaves the page and doesn't undo five filters one by one.
- **Why `sessionStorage` and not `localStorage`?** It belongs to one tab and is empty after the tab is closed. Two tabs don't mix their places.

## Common mistakes

- **Scrolling once and hoping.** The data comes later, and the page jumps back to the top.
- **Fighting the player.** If you scroll while the page still grows, the code must let go. That is what the four listeners in `returnTo` are for.
- **Hiding the menu to save space.** People use a hidden menu less. The numbers are in [ux-review.md](../archive/ux-review.md).

## Try this

1. Remove `settleNow` from the `wheel` event and scroll right after pressing Back. What happens?
2. Use `useState` for `shown` in `GamesPage.tsx`. Run `pnpm e2e moving`. Which test fails?
3. Add a sixth group to `GROUPS`. What has to change in the CSS for the phone?
