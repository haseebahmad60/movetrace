# 19. Deja vu filters and the conversion rate

## What it does

- The Deja vu page has filters: playing as White or Black, time control, when the games were played, opening, result, and how many games a pattern needs. You can sort by most games, lowest score first, or most mistakes.
- The Overview has a "Converted" tile: when you had a winning position, how often you won.

## How the filters work, step by step

1. `loadDejaVu` (apps/web/src/dejavu.ts) loads every game once, with its cached position keys, time class, date and opening family. It keeps each mistake's game id and keys.
2. When a filter changes, the page calls `findDejaVu(data, filter, minGames)`. That calls `filterGames` (core) to keep only the matching games.
3. It also keeps only the mistakes from those games. Otherwise "your mistakes here" would count mistakes from games you filtered out.
4. Then the same `repeatedPositions` and `repeatedStructures` as before run on the smaller list. They make one pass over the positions, so this is quick even for 2,000 games.
5. The page sorts the result with the chosen order and shows the top 50.

The opening family comes from the link Chess.com puts in every PGN, like `.../openings/Sicilian-Defense-Najdorf-Variation`. `openingFamily` keeps words up to "Defense", "Opening", "Game", "Gambit", "Attack" or "System", so "Sicilian Defense". Full variation names would split your games into groups of one or two, which tells you nothing.

## How conversion works

`reachedWinning(positions, color)` in packages/core/src/conversion.ts checks whether your win chance was 80% or more at any point. `conversion(games)` counts those games and how many you won. Positions come from the stored analysis, so only analyzed games count.

## Files to read, in order

1. packages/core/src/opening.ts and its test
2. packages/core/src/deja-vu.ts (`filterGames`) and the new test at the bottom of deja-vu.test.ts
3. apps/web/src/dejavu.ts (`findDejaVu`)
4. apps/web/src/pages/DejaVuPage.tsx (filters, `useMemo`)
5. packages/core/src/conversion.ts, then StatTiles.tsx
6. docs/competitor-review.md: why these two features

## Behind the scenes

- **useMemo** keeps the computed result until the data or a filter changes, so typing elsewhere on the page doesn't redo the work.
- **Filters as strings.** The page stores each filter as the select's value ('' means any) and converts to the core `DejaVuFilter` type in one function, `toFilter`. That keeps the selects simple.

## Common mistakes

- Filtering the games but not the mistakes (the counts look wrong).
- Calling a draw from a winning position a conversion. Only a win counts.

## Try this

1. Add a filter for your rating at the time (games where you were rated under 1200, for example).
2. Change the conversion threshold from 80% to 70%. How does your number change?
3. Add a fourth sort order: highest score first, to see your best positions.
