# The site and the app, looked at again (Dec 30, 2026)

Haseeb asked for no more features, and for a thorough look at the website and the installed app with real and useful improvements. This page says how we looked, what we found, what changed and what we left alone. The reasons are in decisions.md, D-620 to D-632.

## How we looked

- With real data: 4,887 public Chess.com games of the owner, imported into a test browser, 300 of them analyzed there. The games stay out of the project.
- As a website and as an installed app. The app was started from nothing each time, because a phone closes apps all the time.
- On a laptop window of 1366 by 650, and in the size of a Redmi Note 10 Pro, upright (393 by 830) and on its side (about 370 high). At the end, 15 pages in 12 window sizes.
- On our test computer, at half its speed (closer to a phone) and on slow connections.
- By solving puzzles, reviewing games, drilling, winning games back, and reading every sentence the app says about a move.
- With two devices and one account: a laptop with everything on it, and a phone that logs in for the first time.
- With the usual tools: axe for accessibility, Lighthouse for the first page, the reports in Sentry and the logs of Vercel.

## What was good already

- axe found nothing against WCAG 2.2 AA on 19 pages.
- Lighthouse gives the first page 100 of 100 on a computer in all four groups. On a phone it is 93 for speed and 100 for the rest.
- No real error of a player in Sentry in 30 days, and none in the logs of the API in 7 days.
- All 78 browser tests passed before we changed anything.

## What we found, most useful first

| #   | What a player notices                                                                                        | Before                          | Now                                | Decision     |
| --- | ------------------------------------------------------------------------------------------------------------ | ------------------------------- | ---------------------------------- | ------------ |
| 1   | The app starts from nothing, and Deja vu, "This week", the sessions and Openings count for seconds each time | 3.3 to 11 s                     | 0.6 to 1.1 s                       | D-620, D-621 |
| 2   | After every solved puzzle, N or Enter had to be pressed twice                                                | 2 presses                       | 1                                  | D-626        |
| 3   | The daily review said "Puzzle 1 of 300" and never ended                                                      | 300 puzzles                     | As long as your daily goal         | D-623        |
| 4   | With the phone on its side the board was cut off                                                             | Began at pixel 147 of 370       | Whole board, the text beside it    | D-625        |
| 5   | On a phone, Back left the page when a menu or a drill was open. Pulling down started the app again           | The puzzle was gone             | Back closes what is open           | D-624        |
| 6   | On a slow connection the app waited for the site at every start, although its files were on the phone        | 1.8 s, or 5 s without an answer | 0.3 s                              | D-622        |
| 7   | The better move threatens checkmate, and the explanation didn't say so                                       | 37 of 497 mistakes              | Said, checked with another library | D-627        |
| 8   | On a phone the Games page showed filters and hardly a game. On a laptop the names were broken up             | First game at pixel 720 of 830  | Pixel 558. One line for each game  | D-625        |
| 9   | The Games page needed long to show its first game                                                            | 1.1 s, frozen for 0.54          | 0.6 s, frozen for 0.15             | D-628        |
| 10  | In a review on a phone the tools stood above the reason                                                      | The reason was off the screen   | The reason first                   | D-625        |
| 11  | With a laptop and a phone: finished drills, games won back and the puzzle rating stayed on one of them       | The second device started over  | The same on both                   | D-629        |
| 12  | After an import nothing could be said about the new games until all of them were read                        | 33 s                            | 5 s                                | D-632        |
| 13  | A new device searched the repeated positions again, although the laptop had the answers                      | 6,446 positions, 6.5 minutes    | None, 720 KB to read               | D-631        |
| 14  | A new device greeted a player of many weeks like a stranger                                                  | Sample games, no "Log in"       | The next puzzle, and one press     | D-630        |

The times in 1 are at half the speed of our test computer, those in 9 at a quarter, those in 12 and 13 at full speed. The old and the new version were measured with copies of the same browser profile. Haseeb's phone will have other numbers.

## Looked at and left alone

- **The first start after an update, or on a new device.** Then there is no last answer, and Deja vu counts for some seconds. It happens once, and since D-632 it is short.
- **106 of 497 mistakes still say "X was better" without a reason.** Often the reason is a plan, and our rules can only see facts. A wrong reason would be worse than none.
- **The Games page with thousands of analyzed games.** With all 4,887 analyzed (made up for the test) its first visit takes 1.3 seconds, and 2.3 at half speed. Later visits are quick. Nobody has that many analyzed games yet, so this can wait.
- **The board on a window of 1024 by 600** is 280 pixels wide on Deja vu. That is an old netbook, or a very small window.
- **Drawing only the rows in view.** It would save a tenth of a second and break the browser's search in the page.
- **Sounds for moves, and "Don't show this puzzle again".** These are new features.

## To measure it again

1. Fill a browser profile with many games, close the browser and copy the folder. Every measurement starts with a fresh copy.
2. Build the old and the new version, and open the same copy with both, one after the other.
3. Measure the second start, not the first. Players have it every day.
4. Slow down the whole browser and not only the page. The browser's own slow-down in the developer tools leaves the workers at full speed.
