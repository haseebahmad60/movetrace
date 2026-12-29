# 19. Deja vu filters and the conversion rate

## What it does

- The Deja vu page has filters: playing as White or Black, time control, when the games were played, opening, result, and how many games a pattern needs. You can sort by most games, lowest score first, or most mistakes.
- The Overview has a "Converted" tile: when you had a winning position, how often you won.

## How the filters work, step by step

1. `loadDejaVu` (apps/web/src/dejavu/dejavu.ts) loads every game once, with its cached position keys, time class, date and opening family. It keeps each mistake's game id and keys.
2. When a filter changes, the page asks a worker for new lists (`dejaVuForPage`, see note 106). There, `dejaVuLines` calls `filterGames` (core) to keep only the matching games.
3. Then `findSpots` and `findStructures` run on the smaller list. They make a few passes over the positions.
4. "Practice 3 puzzles from here" counts only mistakes from the games of that entry. Otherwise the number would include games you filtered out.
5. The page sorts the lists itself, so a new order needs no worker.

The opening family comes from the link Chess.com puts in every PGN, like `.../openings/Sicilian-Defense-Najdorf-Variation`. `openingFamily` keeps words up to "Defense", "Opening", "Game", "Gambit", "Attack" or "System", so "Sicilian Defense". Full variation names would split your games into groups of one or two, which tells you nothing.

## How conversion works

`reachedWinning(positions, color)` in packages/core/src/conversion.ts checks whether your win chance was 80% or more at any point. `conversion(games)` counts those games and how many you won. Positions come from the stored analysis, so only analyzed games count.

## Files to read, in order

1. packages/core/src/opening.ts and its test
2. packages/core/src/deja-vu.ts (`filterGames`) and the new test at the bottom of deja-vu.test.ts
3. apps/web/src/dejavu/dejavu-lists.ts (`loadDejaVuLists`, `dejaVuLines`)
4. apps/web/src/dejavu/DejaVuPage.tsx (filters, `useMemo`)
5. packages/core/src/conversion.ts, then StatTiles.tsx
6. docs/archive/competitor-review.md: why these two features

## Behind the scenes

- **useMemo** keeps the sorted lists until the data or a filter changes, so typing elsewhere on the page doesn't redo the work.
- **Filters as strings.** The page stores each filter as the select's value ('' means any) and converts to the core `DejaVuFilter` type in one function, `toFilter`. That keeps the selects simple.

## Common mistakes

- Filtering the games but not the mistakes (the counts look wrong).
- Calling a draw from a winning position a conversion. Only a win counts.

## Try this

1. Add a filter for your rating at the time (games where you were rated under 1200, for example).
2. Change the conversion threshold from 80% to 70%. How does your number change?
3. Add a fourth sort order: highest score first, to see your best positions.
