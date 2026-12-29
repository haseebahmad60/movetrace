# 114. Showing less at first

Decisions D-572 to D-575. Read note 95 (the menu and the back button) first.

## What it does

The menu has Home, Puzzles, Deja vu, Games and More. More opens a list of the other six pages, each with a line about what it is for. The Puzzles page shows three ways to train, and the rest folds away. Nothing was deleted.

## Why

A newcomer doesn't know what Insights or Tutor are. Ten pages at once ask them to choose before they know anything. This has a name: progressive disclosure. Show what most people need now, and keep the rest one click away.

## How it works, step by step

1. `nav.ts` has two lists, `MAIN_PAGES` and `MORE_PAGES`. The menu is drawn from them, and the tests read the same lists.
2. `MoreMenu` is a button and a list. The button says whether the list is open with `aria-expanded`, so a screen reader knows it too.
3. The list closes with Escape, with a click elsewhere, when the focus leaves it, and when a page is picked.
4. On a page from the list, "More" is marked, so you still see where you are.
5. The extra training sessions are in a `<details>` element. The browser opens and closes it by itself, without code of ours.

## Files to read, in this order

1. `apps/web/src/nav.ts`
2. `apps/web/src/components/SiteHeader.tsx`: `SiteNav`, `MoreMenu`, `DemoChip`
3. `apps/web/src/components/TrainingSessions.tsx`
4. `apps/web/src/components/puzzle-parts.tsx`: `PuzzleOrigin`
5. `apps/web/src/components/board.css`: the rank numbers
6. `e2e/demo.spec.ts`: the test for More

## Behind the scenes

- **Not `role="menu"`.** That role is for menus as in a desktop program, with arrow keys. Ours is a list of links, and Tab works as everywhere else. A wrong role is worse than none.
- **`pointerdown`, not `click`.** A click elsewhere should close the list at once. `pointerdown` comes first and fits mouse and finger.
- **Listeners only while open.** `MoreMenu` listens to the whole page only when the list is open, and takes the listeners away after that.
- **Why were the rank numbers so faint?** The board's own style colors them light on dark squares and dark on light ones, made for its own colors. Our board has others. Our rule needs a higher specificity to win, so the class name is written twice: `.cg-wrap.cg-wrap`.
- **The empty panel.** Before the first move, the panel beside a puzzle had nothing to say. Now it says which game the position is from. It must not give a hint, so it doesn't name the kind of mistake.

## Common mistakes

- Hiding things and calling it simple. A hidden page needs a name and a line that say what is there.
- Forgetting the keyboard. Try More with Tab, Enter and Escape only.
- Changing addresses along with the menu. Bookmarks and links in old notes would break.

## Try it yourself

1. Move Openings from `MORE_PAGES` to `MAIN_PAGES`. What else do you have to change? What happens at 390 pixels?
2. Take the `onBlur` out of `MoreMenu` and use only Tab. What is wrong now?
3. Write `.cg-wrap` once instead of twice in `board.css`. Look at the numbers.
