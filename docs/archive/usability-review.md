# Usability review: Nielsen's 10 heuristics

Done Dec 16, 2026, after Haseeb tried the live app. He found three problems, and I went through the whole app against Jakob Nielsen's 10 usability heuristics. Heuristics are rules of thumb, not tests, so this is a checklist review (a "heuristic evaluation"), not a study with users.

## What Haseeb reported

1. After importing games, nothing happened. The user didn't know where the games were or what to do next.
2. The Games page said "analyzed" after analysis. It should show the accuracy.
3. Stats and weak spots should be at the top.

All three are fixed:

1. After an import, a card says "Next: analyze your games", estimates the time, and has an **Analyze now** button that starts the analysis and opens the Games page. The new **Overview** home page always shows the next step (import, analyze or train) with a button.
2. Each game shows **your accuracy** (Lichess's method, decision D-032), colored by band, plus blunders and other errors that link to that game's mistakes.
3. The Overview and Games pages start with five stat tiles (games, average accuracy, score, blunders per game, puzzles due) and the weak-spots card.

## The 10 heuristics

| #   | Heuristic                       | What was wrong                                                                                      | What changed                                                                                                                                                                                                                                          |
| --- | ------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Visibility of system status     | Analysis progress only showed on the Games page and disappeared when you left it. No time estimate. | Analysis runs outside the pages and shows in the header ("Analyzing 3/20 · 4 min left") on every page. Time estimates before and during. Puzzles tab shows how many are due. Import button says "Importing...".                                       |
| 2   | Match with the real world       | Best moves shown as "e2e4". Clock shown as "556s". Lowercase "rapid", "win".                        | Moves in SAN ("Nc5"), clock as "9:16", capitalized labels, "Your accuracy" with a tooltip.                                                                                                                                                            |
| 3   | User control and freedom        | Browser Back did nothing; refresh went to Import. No way out of a puzzle.                           | Every page has its own address (hash routing, D-033), so Back, refresh and bookmarks work. Puzzles have "Show the answer" and "Skip". Analysis has Stop.                                                                                              |
| 4   | Consistency and standards       | Buttons all looked equally important, and empty pages each said something different.                | The main action on a card is a filled green button; less important ones (Skip, Show the answer, Stop) are outlined. The same next-step card and empty-state pattern is used on every page. Navigation tabs say which page you're on (`aria-current`). |
| 5   | Error prevention                | You could import with no time control picked, or a From date after To.                              | The form says what's wrong and disables Import until it's fixed.                                                                                                                                                                                      |
| 6   | Recognition rather than recall  | You had to remember the order: import, then Games, then Analyze, then Puzzles.                      | The Overview's "Step 1/2/3 of 3" card, empty states with a button to the right page, and "How Movetrace works" on first visit.                                                                                                                        |
| 7   | Flexibility and efficiency      | Every puzzle needed a mouse click on "Next".                                                        | N or Enter goes to the next puzzle. Mistakes table rows work with the keyboard. Links from a game straight to its mistakes.                                                                                                                           |
| 8   | Aesthetic and minimalist design | The Games page led with a counter sentence and controls, and the table was the only data.           | Numbers first in tiles, one sentence per card, details on click (Mistakes shows the board only for the selected row).                                                                                                                                 |
| 9   | Help users recover from errors  | Import errors showed raw text like "HTTP 404 for https://...".                                      | Plain messages: no such Chess.com player, slow down and retry, check your connection.                                                                                                                                                                 |
| 10  | Help and documentation          | No explanation of what the app does or what accuracy means.                                         | "How Movetrace works" on the empty Overview, hints under each stat, tooltips on column headers.                                                                                                                                                       |

## Ideas from the apps Haseeb listed

Taken:

- **Accuracy per game** (Lichess, Chess Coach, Chess.com). Computed exactly like Lichess, from our own engine evals (D-032).
- **A dashboard with headline numbers and top weaknesses** (Chess Coach, Chessigma's player report). That's the Overview.
- **"What to do next" guidance** (Chess Coach's sync, analyze, train flow).
- **Accuracy and errors per game, linked to the mistakes** (Lichess "Learn from your mistakes").

Not taken yet, and why:

- **Comparing you with players at your rating** (Aimchess). Needs data from many other players.
- **Generated lessons and an AI coach** (Chess Coach, DecodeChess). Lessons are out of scope in CLAUDE.md.
- **Opening repertoire gaps** (Chessbook, Opening Scanner, Chess Professor). A good next feature. It needs an opening tree from your games, a bigger job than this pass.
- **Difficulty from human-like models** (blunder.clinic with Maia). Maia is out of scope in CLAUDE.md.
- **Time trainer** (Aimchess). The clock insight on the Mistakes page covers the first step.
