# Using Movetrace as a player (Dec 24, 2026)

Haseeb asked for a better look, better use and better "other functioning things", with no new features. This page says what was wrong, how we know, and what changed. The reasons are in decisions.md, D-470 to D-480.

## How we looked

We used the running app as four players: a first visit, 60 fresh games without analysis, 833 analyzed games with weeks of practice, and the same player with a second account. Each page was opened on a laptop window of 1366 by 650 (Haseeb's size) and on a phone of 390 by 760, light and dark. We took pictures before and after, measured the time until a page can be used, walked through the pages with the Tab key, and ran an accessibility check (axe).

## Problems, worst first

| #   | Problem                                                                                                                                               | How we know  | Now                                                                        | Decision |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------- | -------- |
| 1   | The puzzles took 2.4 seconds from the home page until you could move, and 7 on a processor four times slower.                                         | Measured     | 0.9 and 1.1 seconds                                                        | D-470    |
| 2   | The home page said "Finding what to work on" beside an empty half for 1.2 seconds. On a slow computer the headline and the button then changed twice. | Seen         | Complete after 0.3 seconds. A new headline waits behind a link             | D-471    |
| 3   | On every page with a board the buttons moved up and down with the text. On a phone they were below the screen.                                        | Seen         | One fixed place for the answer, one for the buttons                        | D-474    |
| 4   | After a wrong move the piece jumped back at once. The reason stood somewhere else.                                                                    | Seen         | A red cross on the move for 0.7 seconds, and the reason in the fixed place | D-474    |
| 5   | The Games page showed one game on a laptop and none on a phone before you scrolled.                                                                   | Counted      | Seven and two                                                              | D-475    |
| 6   | Back from a game put you at the top of the list again.                                                                                                | Seen         | The same place, with the same things open                                  | D-473    |
| 7   | The links of the menu moved when you changed the page. On a phone and a small window they were behind a "Menu" button.                                | Seen         | Always visible, at the bottom on a phone                                   | D-472    |
| 8   | A page without data said so in eight ways, and some had no way on.                                                                                    | Seen         | One text and the one button that helps                                     | D-478    |
| 9   | On Mistakes, the weak spots filled the first screen, and on a phone the table was cut off.                                                            | Seen         | One line that opens, and a list on a phone                                 | D-476    |
| 10  | Deja vu needed 1 second from Home and froze for 0.4 of it.                                                                                            | Measured     | 0.5, frozen for 0.1                                                        | D-477    |
| 11  | The import form had seven more fields between the name and the button.                                                                                | Seen         | A name and a button                                                        | D-479    |
| 12  | After a failed "Sync now" the page promised another try, but there was none. A broken restore lost its "51% restored".                                | Browser test | Every failed sync tries again                                              | D-480    |
| 13  | Deja vu could say "the last time you went wrong with Nf6" about a game where Nf6 did no harm.                                                         | Seen         | It names the game and the move that did go wrong                           | -        |
| 14  | Openings had no title while it loaded. Lines that open a table were 21 px high, and the dots for the games of a position 14.                          | axe          | Titles at once, and at least 24 px                                         | -        |

The times are from a test browser in the cloud, with 833 real public games. The old and the new version were measured on the same data with the same steps. Haseeb's laptop will have other numbers.

## What we took from others

- **The menu.** The Nielsen Norman Group [measured hidden menus](https://www.nngroup.com/articles/hamburger-menus/). On phones people used a hidden menu in 57% of the cases and a partly visible one in 86%. On a desktop they needed at least 39% more time when it was hidden. Google's design guide [suggests a bar at the bottom](https://m1.material.io/components/bottom-navigation.html) for three to five main places. We have five.
- **The review.** A player [complained about Chess.com's new review](https://www.chess.com/forum/view/site-feedback/detailed-critique-of-new-game-review-110227953) on phones: the graph disappears when you look at a move, about five moves are visible, and the best move needs several taps. Here the graph, the whole list of moves and the best move stay on one page.
- **The links.** The groups in the menu are normal links, so a middle click opens a new tab and a screen reader says where you are.

## Left as it is

- After the very first import the first advice still needs some seconds. Nothing is known about the player yet.
- The import form keeps the name of the last import filled in, because Haseeb asked for that on Dec 22.
- Sounds for moves, as on Lichess and Chess.com, would be a new feature. Only if Haseeb wants them.
