# Glossary

Terms you might meet in this project, one or two lines each. Alphabetical. New terms are added as features land.

**Accuracy (chess)**: A 0 to 100 score for how close a player's moves were to the engine's. Ours uses Lichess's formula over the drop in win chance per move.

**argon2**: A password hashing algorithm built to be slow and memory-hungry on purpose, so guessing passwords by brute force is expensive. We store the argon2 hash, never the password.

**Argon2id**: The recommended variant of argon2, resistant to both GPU cracking and side-channel attacks.

**aria-expanded**: Tells screen readers whether a button's menu or panel is open.

**Async generator**: A function written `async function*` that hands back values one at a time with `yield`, waiting between them. Our importer yields one month of games at a time.

**Authentication vs authorization**: Authentication answers "who are you?" (login). Authorization answers "are you allowed to touch this?" (ownership checks on every query).

**Authorization code flow**: The usual OAuth sign-in. The browser goes to the provider (Google), comes back with a one-time code, and the server swaps that code for tokens using a secret only the server knows.

**Back-rank mate**: Checkmate by a rook or queen on the king's first rank, when the king's own pawns block its escape.

**Backoff (exponential)**: After a failed request, wait before retrying, and double the wait each time (1 s, 2 s, 4 s...). Stops a client from hammering a busy server.

**Backup format version**: A number in an exported file that says how it is structured, so a newer app can still read older files and refuse files it doesn't understand.

**Brilliant move (!!)**: Here: the best move, and it gives up a piece that the opponent may really take. The next best move is at least 10 points of win chance worse, and the player doesn't stand badly after it.

**Bundler**: A tool (Vite, tsup, esbuild) that follows your imports and combines many source files into a few output files a browser or Node can run.

**Capture phase**: The first half of a DOM event's trip: from the window down to the target. A listener with capture: true runs before listeners on inner elements.

**CC0**: A way to give a work to everybody: use it for anything, without asking. Lichess publishes its puzzles and games like this.

**Centipawn**: One hundredth of a pawn. How engines express an advantage: +150 means White is up the equivalent of 1.5 pawns.

**chess.js**: A JavaScript library that knows the rules of chess: legal moves, check, mate, and reading and writing FEN and PGN.

**chessground**: The board UI library that Lichess uses. It draws the board and handles dragging pieces, but knows nothing about the rules.

**CI (continuous integration)**: Running the checks (lint, tests, build) automatically on every push, on a clean machine. Ours is GitHub Actions.

**Client id**: The id a row has in the browser's queue, sent with the item so the server can say which rows it stored.

**Cold start**: The wait when a sleeping server has to start before answering. On Vercel, a function instance that hasn't run for a while needs a second or two to start.

**Composite primary key**: A primary key made of two or more columns together, like (mistake_id, tag_id) in `mistake_tags`.

**Container / image (Docker)**: An image is a frozen file system with everything an app needs to run (Node, code, dependencies). A container is a running copy of an image, isolated from the rest of the machine.

**Conversion (chess)**: Turning a winning position into a win. Our conversion rate is the share of games you won after reaching 80% win chance.

**Cookie flags (httpOnly, Secure, SameSite)**: httpOnly hides the cookie from JavaScript; Secure sends it only over HTTPS; SameSite=Lax stops the browser from sending it with POSTs that come from other sites.

**COOP / COEP**: Two HTTP headers (Cross-Origin-Opener-Policy and Cross-Origin-Embedder-Policy). Together they make a page "cross-origin isolated", which the browser requires before it allows `SharedArrayBuffer`. Multi-threaded Stockfish needs `SharedArrayBuffer`.

**CORS (cross-origin resource sharing)**: Browser rule that a page may only read responses from another site if that site allows it with an `Access-Control-Allow-Origin` header. Chess.com's API allows everyone.

**CSRF (cross-site request forgery)**: An attack where another website makes your browser send a request to our API, and the browser attaches your login cookie automatically. Defended with SameSite cookies and checks on the request origin.

**CSS variable**: A value like --bg: #faf8f4 set once and used with var(--bg). Changing the variables on <html> retheme the whole page.

**Cubic time (O(n³))**: Work that grows with the cube of the input. 10 times more puzzles means 1,000 times slower. The old puzzle shuffle was like this.

**Debounce**: Waiting until changes stop for a moment before acting. Auto-sync waits 8 seconds after the last change, so a run of puzzles becomes one request instead of twenty.

**Deflection**: Forcing a defender to leave the square it guards, usually with a check or a capture.

**Dependency injection**: Passing a function's helpers (like `fetch` or a clock) in as parameters instead of hard-coding them, so tests can pass fakes. See `PoliteFetcher`.

**Derived state**: A value computed from other data instead of stored, like XP from the attempts log. It can never disagree with its source.

**Dexie**: A small library that makes IndexedDB pleasant to use (promises, simple queries, schema versions).

**Discovered attack**: Moving one piece out of the way so the piece behind it attacks something. With check it's a discovered check.

**Docker Compose**: A tool that starts several containers together from one file (`compose.yaml`), here PostgreSQL and the API.

**Drizzle**: The TypeScript ORM we use. You describe tables in TypeScript and write queries that look like SQL; it also generates migration files.

**ECO code**: A letter and two digits (A00 to E99) naming a chess opening, from the Encyclopaedia of Chess Openings.

**Empty state**: What a page shows when it has no data yet. A good one says why it's empty and has a button to fix that.

**End-to-end (e2e) test**: A test that drives the whole app like a user, through a real browser, the real API and a real database. Slow, but catches bugs between the parts.

**Environment variable**: A setting given to a program from outside, like `DATABASE_URL`. Keeps secrets and per-environment values out of the code.

**ESLint**: A tool that reads code and reports likely bugs and bad patterns without running it.

**Eval bar**: A vertical bar beside the board that shows who is better and by how much. Here it uses the win-chance curve, so +8 and +15 look almost the same.

**Eval graph**: A chart of who was winning over the whole game. Big jumps mark the moments where the game changed.

**Exponential backoff**: Waiting longer after each failure before retrying: 30 seconds, 1 minute, 2 minutes, up to 10. It keeps a broken server or network from being hammered.

**FEN (Forsyth-Edwards Notation)**: One line of text that describes a chess position: piece placement, side to move, castling rights, en passant square, halfmove clock, fullmove number.

**Fixture**: Saved test data, like the month of Chess.com games in `packages/core/test/fixtures`. Makes tests repeatable.

**Flaky test**: A test that sometimes passes and sometimes fails without any code change, usually because of timing or outside services.

**Foreign key**: A column that must match a row in another table, like `games.account_id` pointing at `chess_accounts.id`. `ON DELETE CASCADE` deletes the child rows when the parent goes.

**Fork**: One piece attacking two or more enemy pieces at once, so the opponent can only save one.

**Gamification**: Game elements (points, levels, streaks, badges) added to something that isn't a game, to build a habit.

**Gate**: A check at the end of a roadmap phase that must pass before the next phase starts.

**GPL-3**: A "copyleft" open-source license. Anyone may use and change the code, but if they distribute it, they must share their source under GPL-3 too. We must use it because Stockfish and chessground are GPL-3.

**Great move (!)**: Here: the best move when the second-best move is at least 20 points of win chance worse, so it was the only good one.

**Harmonic mean**: n divided by the sum of 1/x. Much more sensitive to small values than the normal mean, so one very bad move pulls a game's accuracy down.

**Hash routing**: Keeping the current page in the part of the URL after `#`. The browser never sends it to the server, so a static host works, and Back and refresh behave.

**Hash table (engine)**: Memory where Stockfish remembers positions it already searched. Cleared with `ucinewgame` between games.

**Headless browser**: A real browser running without a window, controlled by a script. Playwright uses one for tests and our benchmark.

**Health check**: A cheap endpoint (`/health`) a host or a test calls to see if the server is alive. CI's Docker job checks it.

**Heuristic**: A simple rule of thumb that is right most of the time but not always. Our motif detectors are heuristics.

**Heuristic evaluation**: Checking a design against a list of usability rules (such as Nielsen's 10) instead of testing with users. Cheap, catches obvious problems.

**httpOnly cookie**: A cookie the browser sends with requests but JavaScript on the page can't read. If an attacker injects a script into the page, it still can't steal the session.

**ID token**: A JWT from an OpenID Connect provider saying who the user is (an id, an email). We read `sub` and `email` from Google's.

**Idempotent**: Doing an operation twice has the same effect as doing it once. Makes retries safe. Reading a month of games again is safe, because known game ids are skipped.

**IDOR (insecure direct object reference)**: The bug where a logged-in user can read or change someone else's data just by sending another id. Prevented by checking ownership in every query.

**Inaccuracy**: A move that loses 10 to 20 points of winning chance. Smaller than a mistake; not turned into puzzles.

**Index (database)**: A sorted lookup structure on one or more columns that makes searches fast, like the index at the back of a book.

**IndexedDB**: A database built into every browser. It stores much more than localStorage and doesn't block the page.

**Key moment**: One of the few moves that decided a game, here the worst errors by either player.

**Live query**: A Dexie query that re-runs by itself when a table it read changes. `useLiveQuery` connects it to React.

**Lockfile (`pnpm-lock.yaml`)**: Records the exact version of every installed package, so every machine installs the same thing.

**Logistic curve**: An S-shaped curve, steep in the middle and flat at both ends. We use one to turn centipawns into win percent.

**Material swing**: How much the material balance changes over a line, in pawns (knight and bishop 3, rook 5, queen 9).

**Migration**: A versioned script that changes the database schema (add a table, add a column). Migrations run in order, so every database ends up with the same schema.

**Monorepo**: One Git repository holding several related packages or apps. Ours holds core, web and api.

**Motif**: A recurring tactical idea, like a fork, a pin or a back-rank mate.

**Multi-stage build**: A Dockerfile with several `FROM` steps. Early stages build; the last one copies only what's needed to run, so the final image is small.

**MultiPV**: A UCI option that makes the engine search several best moves at once, each with its own score. MultiPV 2 gives the best and the second-best move.

**Nielsen's 10 heuristics**: Jakob Nielsen's rules of thumb for usable interfaces, such as "visibility of system status" and "recognition rather than recall". See docs/archive/usability-review.md.

**Normalization / third normal form**: Designing tables so every fact is stored once, in the table it belongs to. Avoids copies that can disagree.

**OAuth 2.0 / OpenID Connect (OIDC)**: OAuth lets an app act with your permission at another service. OIDC adds sign-in on top: the ID token. "Sign in with Google" is OIDC.

**OAuth client (Google)**: The record in Google Cloud that identifies our app to Google: a client id (public), a client secret (private) and the allowed redirect addresses.

**OAuth state parameter**: A random value sent to the provider and kept in a cookie. If the value that comes back doesn't match, someone else started the sign-in, so it's refused (a CSRF defense).

**Offline-first**: The app saves to the device first and syncs to the server later, so losing the connection loses no work. A service worker keeps the app's files, so the page opens without a connection too (D-280).

**Opening family**: The main name of an opening without its variation, like "Sicilian Defense" instead of "Sicilian Defense Najdorf Variation".

**ORM (object-relational mapper)**: A library that lets you work with database tables through code instead of writing SQL strings by hand. Ours is Drizzle, which stays close to SQL.

**Pages Function**: A small piece of server code Cloudflare Pages runs for some URLs. Ours forwards /api/* to the API.

**Parameterized query**: SQL where user values are sent separately from the query text ($1, $2), so they can never change the query. Prevents SQL injection.

**Partial failure**: When some items of a batch succeed and others don't. The server lists the saved and skipped ids, so the client deletes exactly the saved ones.

**PGlite**: PostgreSQL compiled to WASM. It runs inside a Node process, so tests get a real Postgres without installing a server.

**PGN (Portable Game Notation)**: The standard text format for a whole chess game: headers (players, date, result) and the moves.

**Pin**: A tactic where a piece can't move without exposing a more valuable piece (or the king) behind it on the same line.

**Playwright**: A library that controls real browsers (Chromium, Firefox, WebKit) from code. Used for the e2e tests and the benchmark.

**Ply**: One move by one side. A "move" in chess notation is two plies (White's and Black's).

**pnpm workspace**: pnpm's feature for monorepos. Packages in the repo can depend on each other with `workspace:*`.

**Position key**: Our name for a FEN with the last two fields (move counters) removed, so the same position matches no matter which move it was reached on. See `packages/core/src/position-key.ts`.

**Prettier**: A code formatter. It rewrites code into one consistent style.

**Principal variation (PV)**: The line of moves the engine thinks both sides will play. Its first move is the engine's best move.

**Proxy**: A server that receives a request and forwards it to another server.

**Puzzle theme (Lichess)**: A tag like `fork` or `endgame` on a Lichess puzzle. Found by a program and corrected by players' votes.

**Rate limit**: A cap on how many requests a client may send in some time. Going over it gets `429 Too Many Requests`.

**Rate limiting**: Capping requests per client per time window. We use it to slow down password guessing.

**Refutation**: The opponent's best reply that shows why your move was bad.

**Reliability (weak spots)**: Our plain label for sample size: under 6 examples is a hint, 6 to 14 is some evidence, 15 or more is strong.

**Removing the defender**: Capturing the piece that defends something, so that the thing it defended can be taken.

**Sacrifice**: Giving up material on purpose, for an attack or a better position.

**Sample size**: How many examples a number is based on. 3 of 4 is 75%, and so is 30 of 40, but only the second is good evidence.

**Search depth**: How many plies ahead the engine looks. Deeper is stronger but slower. We use 14.

**Seeded random generator**: A random number generator that gives the same sequence for the same starting number (seed). Makes random code testable.

**Session**: The server's record that a browser is logged in. Ours is a row in `sessions`, found through the cookie.

**SHA-256**: A fast hash function. Fine for long random tokens, wrong for passwords (too fast to slow down guessing).

**Single-flight**: Making sure only one copy of an operation runs at a time; callers that arrive meanwhile share its result. `syncNow` is single-flight so two syncs never send the same rows at once.

**Skewer**: The reverse of a pin: a valuable piece is attacked, and when it moves, a piece behind it on the same line is captured.

**Skip link**: A link at the very top, visible on keyboard focus, that jumps past the navigation to the main content.

**SM-2**: The spaced repetition algorithm behind Anki. Each item has an interval and an "ease"; success multiplies the interval, failure resets it.

**Spaced repetition**: Reviewing something just before you'd forget it. Each success pushes the next review further away; a failure brings it back soon.

**SQL injection**: An attack where user input is pasted into SQL text and changes what the query does.

**Standard error**: How much an average would move if you measured a different sample of the same size. Used to tell a real change from chance.

**State machine**: A fixed set of states and the allowed moves between them, like solving → checking → solved. Makes UI logic easy to check.

**Static file**: A file the web server sends as it is, without running code for it. Our Lichess puzzles are static files.

**Stockfish**: The strongest open-source chess engine. We run a WASM build of it in the browser.

**Streak**: Days in a row with the daily goal met. Counted in the user's local time zone.

**Structure key**: Our name for the board with only the pawns kept, so the same pawn structure matches whatever the pieces are doing. See `packages/core/src/structure-key.ts`.

**Symlink**: A file system entry that points to another folder. pnpm uses them (junctions on Windows) to link workspace packages.

**Test pyramid**: Many fast unit tests at the bottom, fewer integration tests in the middle, a few slow end-to-end tests at the top.

**Time zone offset**: Minutes between UTC and local time. JavaScript's `getTimezoneOffset()` returns UTC minus local, so -300 for Pakistan (UTC+5).

**Timeout**: A limit on how long to wait for an answer. Every wait on a Stockfish worker has one, so a hung worker can't freeze the analysis.

**Timing attack**: Guessing a secret by measuring how long a comparison takes (a normal string compare stops at the first wrong character). `timingSafeEqual` always takes the same time.

**Training session**: A short set of puzzles with one purpose (for example, time pressure), ending with a summary and a suggestion.

**Transaction (database)**: A group of writes that either all happen or none do. We save a game's evals and mistakes in one Dexie transaction.

**TypeScript**: JavaScript with types. The types are checked at build time and removed before the code runs.

**UCI (Universal Chess Interface)**: The text protocol for talking to chess engines. You send `position fen ...` and `go depth 18`, the engine replies with `info ...` lines and finally `bestmove e2e4`.

**UCI stop**: The command that tells a UCI engine to end its search now and answer with the best move found so far.

**Underpromotion**: Promoting a pawn to a knight, rook or bishop instead of a queen, usually to give a check or avoid stalemate.

**Upsert**: Insert a row, or update it if one with the same unique key exists (`INSERT ... ON CONFLICT DO UPDATE`).

**useSyncExternalStore**: The React hook for reading a store that lives outside React (like our analysis run or the URL hash) and re-rendering when it changes.

**Vite**: The dev server and bundler for the web app. Fast because in development it serves files as native ES modules instead of bundling everything.

**Vitest**: The test runner for core and the API. Same API as Jest, but built on Vite.

**WASM (WebAssembly)**: A compact binary format browsers can run at close to native speed. Stockfish's C++ code is compiled to WASM so it runs in the browser.

**Web Locks API**: A browser API (`navigator.locks`) that lets code in several tabs of the same site take turns. Sync holds the lock `movetrace-sync` while it runs.

**Web Worker**: A background thread in the browser. Code in a worker can't touch the page, but it can run heavy work (like Stockfish) without freezing the UI. It talks to the page by sending messages.

**Weighted random sample**: Picking n items at random where heavier items are more likely. We use Efraimidis and Spirakis: give each item the key random^(1/weight) and keep the n largest.

**Welch's t-test**: A way to compare two averages when the groups can have different spreads. Movetrace uses its simple form: a difference beyond a few standard errors counts as real (3 on the Progress page, D-391).

**Win probability**: An engine evaluation turned into "chance to win" (0 to 100%). A drop from 60% to 30% matters a lot; a drop from +9 to +7 pawns doesn't. That's why we score mistakes this way and not in centipawns.

**XP (experience points)**: Points for practice. Here, earned per puzzle attempt and used for levels.

**XSS (cross-site scripting)**: An attacker getting their JavaScript to run on your page. httpOnly cookies limit the damage.

**Zod**: A library that checks data at runtime (request bodies, environment variables) against a schema, and gives you the matching TypeScript type for free.

**Glicko-2**: A rating system by Mark Glickman, used by Lichess. Like Elo, but it also tracks how sure it is about each rating (the rating deviation), so new players move fast and settled players move slowly.

**Rating deviation (RD)**: In Glicko-2, how unsure the rating is. 350 for a new player; it shrinks with every result. Above 110 the rating is shown with a "?" as provisional.

**Puzzle theme**: A label for what a puzzle is about, like "mate in 2", "fork" or "quiet move". Used to pick puzzles to practice.

**Quiet move**: A strong move that is not a check, a capture or a promotion. Harder to find, because nothing forces your eye to it.

**Performance rating**: The rating your results were worth in a set of games: average opponent rating plus 400 times (wins minus losses) divided by games.

**Opening explorer**: A tree of opening moves with how often each was played and how it scored. Lichess has one for all games; Movetrace's shows only yours.

**Median**: The middle value after sorting. Unlike the average, one extreme value barely moves it.

**Baseline (puzzle step)**: The win chance a move is compared with. In Movetrace each step of a puzzle has its own baseline: the engine's eval of that step's position (D-057).

**Soft delete / archive**: Marking a row as gone (here `archived_at`) instead of deleting it, so its history and the rows that point at it stay.

**Transaction**: A group of database writes that all happen or none do. In IndexedDB, read-write transactions on the same tables also run one at a time, which prevents races.

**Race condition**: A bug where the result depends on which of two things happens first, like two tabs both deciding they made "the first attempt".

**Generation counter**: A number that goes up every time the data changes. A cache keyed by it can never serve old results.

**Denominator**: The "out of how many" in a rate. Errors per 100 moves needs the number of moves; without it a count can mislead.

**Standard error**: How much an average would jump around by chance. A change bigger than twice the standard error is unlikely to be luck.

**Fail closed**: When a security check is unsure, it says no. The opposite, fail open, says yes when unsure.

**Sec-Fetch-Site**: A header the browser adds to every request saying whether it came from the same origin, the same site or another site. Pages can't fake it.

**Code splitting / lazy loading**: Cutting the app's JavaScript into files that download only when needed, so the first page opens faster. Here the other pages come right after it, one by one (`loadAhead`, D-481).

**requestIdleCallback**: Asks the browser to run a function when it has nothing else to do. Good for work that can wait.

**Hyper-threading**: Two threads on one physical CPU core. They share the core, so the second thread adds some speed, not double.

**Service worker**: A script the browser keeps between visits that can answer requests from a cache. It is what lets a web app open without a connection.

**Memoization**: Remembering the answer to a function call so the same question isn't worked out again.

**Derived data**: Data computed from other data, like an analysis from a PGN. It must be rebuilt or removed when its source changes (D-071).

**Clock comment (`[%clk]`)**: Chess.com writes `{[%clk 0:09:56.5]}` after each move: the mover's time left. Movetrace reads one per ply and keeps a gap as `null` (D-072).

**Attempt stamp**: The puzzle facts saved on an attempt (kind, length, help, difficulty), so its XP never depends on the current puzzle table (D-074).

**COALESCE**: An SQL function that returns its first argument that is not NULL. `coalesce(kind, excluded.kind)` keeps a stored value and fills it only when empty.

**Rating migration**: Moving a rating made under old rules onto the current scale, once, and keeping the old value for reference (D-075).

**Containing block**: The box an absolutely positioned element is placed against: its nearest ancestor with a `position` other than `static`. If that ancestor is outside a scroll box, the element can stick out of it.

**overflow: clip**: Hides content that sticks out, like `hidden`, but doesn't make a scroll container, so `position: sticky` inside keeps working.

**Open Graph tags**: `<meta property="og:...">` tags that tell LinkedIn, Slack or WhatsApp what title, text and picture to show when someone pastes a link.

**Quiet move**: A move that captures nothing and gives no check, but sets up a threat for the next move.

**Backlog**: Work that has piled up. Here, the puzzles never tried yet.

**Rate and denominator**: A rate is a count divided by how often it could have happened, like errors per 100 moves. The number you divide by is the denominator (D-085).

**Early review**: Solving a puzzle before its review date. It is logged but doesn't change the schedule (D-082).

**FSRS**: A newer spaced-repetition method used by Anki. It estimates how well you remember each card from your past reviews and the time between them.

**High-water mark**: The point up to which work is known to be complete. `importedUntil` is one: every game before it is imported, so the next import starts there (D-087).

**Transposition**: Reaching the same position through a different order of moves (D-100).

**Repertoire**: The openings a player chooses to play as White and as Black.

**Shrinkage**: Pulling a score from a small sample toward the usual average, so a few games can't look like a strong pattern (D-100).

**OAuth**: A way to let an app use your account on another site without giving it your password. You approve it on that site, and the app gets a token.

**PKCE**: An addition to OAuth for apps without a server. The app sends the hash of a secret first and the secret itself later, so a stolen code can't be used (D-101).

**Bearer token**: A string sent in the `Authorization` header. Whoever holds it is treated as logged in, so it must stay private.

**Book move**: An opening move that leads to a known, named position. No engine judgment is needed for it.

**Material balance**: What each side has won and lost in pieces. A knight for a bishop is even, a rook for a bishop is 2 points.

**Recapture**: Taking back on the square where your piece was just taken.

**Key move**: In the review, a move worth stopping at: an error, a great move, or the end of the known opening.

**Moving average**: The average of the last N games, worked out again after every game. It smooths out single good and bad games.

**Standard error**: How much an average would jump around by chance if you played the same number of games again. A difference much bigger than it is probably real.

**Clustered data**: Data where some points belong together, like all moves of one game. They are not independent, so the spread is measured between games.

**Peer comparison**: Comparing a player with others of about the same level. Here the others are the opponents in the same games (D-111).

**Conversion**: Winning a game after reaching a winning position.

**Reservoir sampling**: Picking a fair random sample from a stream without knowing its length or keeping it all in memory (D-151).

**Rating band**: A range of ratings treated as one group, like 1400 to 1599.

**Weighted least squares**: Fitting a line where more certain points pull harder than uncertain ones (D-151).

**Selection bias**: When the way a sample was picked changes the answer, like studying only games that people chose to analyze.

**Spot**: In Deja vu, a repeated position where it is your move, with everything you played there (D-130).

**Slip**: A move that loses 10 or more points of win chance. Deja vu and its drills use the same limit.

**Points lost**: Win chance lost by slips, added up and divided by 100. One point is one whole game.

**Jaccard overlap**: How alike two sets are: the shared items divided by all different items. Deja vu uses it to see if two positions belong to the same line.

**Inverted index**: A map from an item to the places it appears in. `mergeLines` maps each game to the lines it is in, so it doesn't compare every pair of positions.

**CSS grid areas**: Names for the cells of a page's grid. A media query can move a part of the page by changing the names, without touching the HTML.

**CSS containment (`contain: size`)**: Tells the browser that an element's content does not affect its size. Our side panels use it, so a long move list never makes the page taller (D-140).

**Held gain**: Material a line wins and never gives back. It decides how long a puzzle is (D-170).

**prefers-reduced-motion**: A system setting for people who don't want animations. CSS can read it and turn them off.

**Deflection**: Forcing a piece away from the square it guards. The gain must come after it has moved away, or it is no deflection (D-180).

**Counterfactual**: What would have happened otherwise. An explanation compares your move with the better one: only a difference between the two can be the reason (D-180).

**Baseline**: What you compare a number with. Without one, a number can't be good or bad (D-191).

**Persistent storage**: A promise from the browser not to delete a site's data by itself. Asked for with `navigator.storage.persist()` (D-194).

**Code splitting**: Cutting the app into files that load when needed. Each of our pages is one (D-068).

**SPA fallback**: A web host that sends the home page for every unknown address. It hides missing files, so we turn it off with a `404.html` (D-195).

**Profiler**: A tool that records which functions use the time. Use it before making anything faster (D-193).

**Error tracking**: A service that collects errors from real users and groups the same ones together. We use Sentry (D-200).

**DSN**: The address an app sends its error reports to. It is public: it can only send (D-200).

**Source map**: A file that translates squeezed JavaScript back to the original files and lines.

**Redact**: To remove private parts from a text before others see it.

**Race condition**: A bug that depends on which of two things happens first. Two copies of our API running the same migration was one (D-201, solved for good in D-590).

**Advisory lock**: A lock in Postgres that protects whatever we say it does, not a table. Only one holder at a time. We used one around the migrations until D-590.

**Design token**: A named design value, like `--accent` for the green. Pages use the name, so one change updates all of them.

**Variable font**: One font file that holds many weights and widths. We use Archivo's wide, normal and narrow forms from a single file.

**Preload**: A line in the HTML that tells the browser to fetch a file early, before it finds out by itself that it needs it.

**Contrast ratio**: How much text stands out from its background, from 1 to 21. Normal text should have at least 4.5.

**Stale closure**: A function that still uses the values from when it was made, although they have changed since. Timers in React often have this problem; a ref to the newest function solves it.

**Lapse**: In spaced repetition, a review you get wrong. Here the puzzle comes back after one day (D-220).

**Near position**: A position that differs from another in a few squares only. One moved piece changes two squares. Deja vu uses it to see the same mistake in slightly different games (D-230).

**Neutral visit**: In Deja vu, a game in a nearby position where your usual mistake is no mistake. It counts as a game, but it is no proof that you learned something (D-230, D-241).

**Precision**: Of the things a test reports, how many are real. Here: of the moves called mistakes, how many a stronger engine also calls mistakes.

**Recall**: Of the real things, how many a test finds. You can only measure it by also checking what was _not_ reported.

**Stratified sample**: Taking a fixed number from every group (each level and time control), so that small groups are measured as well as big ones. The results are scaled back up afterwards.

**Rate**: A count divided by the chances, like errors per 100 moves. Two players can be compared by rates, not by counts (D-250).

**Standard error**: How much a measured number would move if you played the same number of games again. A gap counts only when it is much bigger than this.

**Regression to the mean**: After something unusually bad, the next result is usually better, also without doing anything. It makes practice look better than it is if you compare with the bad results themselves (D-253).

**Carry-over (transfer)**: Whether something practiced in puzzles also shows in real games.

**Training priority**: The one thing the home page tells you to work on, chosen by what it costs you in points (D-251).

**Cursor**: A bookmark in a long list from the server. The browser sends it back to get the rows after it (D-260).

**Revision**: A number that goes up with every upload. It says which version of a row you have, without using a clock (D-260).

**Lost update**: Two people change the same thing, and the second save wipes out the first. Comparing revisions prevents it (D-261).

**Clock skew**: Two devices disagree about the time. A reason not to let timestamps decide which change is newer.

**Sequence**: A counter in Postgres that never gives the same number twice, even to two requests at once.

**Side to move**: The player whose turn it is. It is the second part of a FEN, `w` or `b` (D-270).

**View of a game**: One player's side of a stored game: their color, result and mistakes. Two imported players have two views of the same game (D-272).

**Last write wins**: The rule that whatever arrives last is kept. Simple, but wrong when an old change arrives late (D-273).

**Clamp**: To cut a value to the nearest allowed one. A time in the future becomes now.

**Threefold repetition**: The same position for the third time, with the same player to move and the same rights to castle and take en passant. The game is a draw (D-274).

**Fifty-move rule**: Fifty moves by each side without a capture or a pawn move make a draw.

**Vendor chunk**: A build file with only the libraries. It changes rarely, so it stays in the browser's cache (D-276).

**Network first**: Ask the site, and use the saved copy only if that fails. Movetrace does this when you reload. Until D-622 it did it at every start.

**Cache first**: Use the saved copy and don't ask the site. Always right for files whose name changes when their content does. For the page itself you must also tell the player about a new version (D-622).

**Stale while revalidate**: Show the saved answer at once, get the new one meanwhile, and put it in its place. Deja vu starts like this (note 126).

**Vary header**: The server's note that an answer depends on certain request headers. A browser cache then treats the same address with other headers as a miss.

**Main thread**: The one thread where a page draws and handles clicks. Long sums there freeze the page, so Movetrace does them in a worker (D-320).

**Long task**: Work that blocks the main thread for over 50 milliseconds. Browsers can list them, which is how the slow home page was measured.

**Structured clone**: How the browser copies data between a page and a worker. It copies lists, objects and dates, but not functions.

**localStorage**: A small store of texts in the browser. A page reads it at once, without waiting. Movetrace keeps small choices there, like the colors of the board (D-341).

**Storage event**: What the browser sends to the other open tabs of a site when one tab changes localStorage. It is how a changed board color reaches them.

**Store**: A value outside of React that several components read. When it changes, all of them render again (`useSyncExternalStore`). `login.ts` and `prefs.ts` are stores.

**Deep link**: An address that opens one exact place in an app, such as `#/settings?section=data`.

**Live region**: A part of a page that a screen reader reads out when its text changes, for example `role="status"`. It must be on the page before the text arrives.

**Foreign key index**: An index on a column that points to another table. Without it, Postgres reads the whole table each time a row that it could point to is deleted (D-342).

**Scope**: Which part of the data a page is about. Here: one Chess.com account, or all of them (`scope.ts`, D-360).

**Backfill**: Filling in a new field for data that was saved before the field existed (D-361).

**Node**: One position the engine looked at while searching. Nodes measure work better than seconds, because they don't depend on the computer.

**Deep scan**: A second, longer look at one game (depth 18 instead of 14). It only changes that game's review (D-370).

**Precision and recall**: Two sides of "how good is a detector". Precision: how many of the flagged moves are real mistakes. Recall: how many of the real mistakes get flagged.

**Standard deviation**: How far values usually are from their average. About 68 of 100 are within one of it, and 95 of 100 within two.

**Random walk**: A path where each step goes up or down by chance. It strays from the start without any reason. A rating does that when your strength stays the same (D-390).

**Mean reversion**: Being pulled back to an average. A rating above your real strength tends to fall again, so luck can't carry it off forever.

**Usual swing**: How far a rating moves by luck alone over some games, one standard deviation of it (`usualSwing`, D-390).

**False alarm (false positive)**: A test says that something changed, but it was luck. A strict limit gives fewer of them, and misses more real changes.

**Permutation test**: Put the data in random order and measure again. What you still find is luck (D-391).

**Multiple comparisons**: If you test ten things, one of them looks special by luck more often than you think. That is why the limit goes up.

**Statistical power**: The chance to notice a real change. 20 games against 20 have almost none for accuracy.

**Modifier key**: Shift, Ctrl or Alt. A mouse event says which of them were held down (`e.shiftKey`), so one click can mean four things (D-420).

**Brush**: chessground's word for the color and width of an arrow. We pick one by its name, like "green".

**Mutation testing**: Break the code on purpose and run the tests. If they still pass, they don't test that part.

**Confounder**: Something else that changed between two groups and explains the difference. Faster games are one when you compare your old games with your new ones (D-441).

**Ref (React)**: A box that keeps a value between renders without drawing the page again. Code that waited for something can read the newest value from it (D-440).

**Content-Security-Policy (CSP)**: A header that tells the browser which scripts a page may run and where it may send data (D-452).

**Clickjacking**: Showing a real site inside a fake one, so a click lands on a hidden button. `frame-ancestors 'none'` forbids it.

**Credential stuffing**: Trying emails and passwords that leaked from other sites. A limit per account slows it down (D-451).

**Defense in depth**: Several walls behind each other, so one hole is not enough.

**/64 (IPv6)**: The block of addresses one home or server gets. It has billions of them, so limits count the block (D-451).

**Layout shift**: Something on the page moves because something else loaded or changed. You miss the button you wanted to press. A fixed place and size prevents it (D-474).

**History entry**: One step for the Back button. `history.state` is a small object the browser stores with it and gives back when you return (D-473).

**Scroll restoration**: Going back to the old place of a page after Back. The browser does it for normal pages. A page that React draws later has to do it itself.

**ResizeObserver**: Tells your code when an element changes its size. Used to scroll again when a page has grown.

**`<details>` and `<summary>`**: A part of a page that opens on a click, built into the browser. Works with the keyboard and needs no JavaScript.

**Touch target**: The area that reacts to a finger. The accessibility rules (WCAG 2.2) want at least 24 by 24 px, and 44 is comfortable.

**Safe area**: The part of a phone's screen that nothing covers, like the line at the bottom of an iPhone. `env(safe-area-inset-bottom)` gives its size.

**Lazy building**: Making a thing only when it is needed. A puzzle is built when it comes on the board (D-470).

**SEO**: Search engine optimization. Making a site easy to find and to read for Google and others (D-490).

**Crawler**: The program of a search engine that fetches pages and follows their links.

**Canonical address**: The one address of a page that a search engine should show, when the page can be reached in several ways.

**JSON-LD**: A block of JSON in a page that tells machines what the page is about. The browser doesn't run it.

**URL fragment**: The part of an address after `#`. It stays in the browser and is never sent to the server.

**Precision (of a label)**: Of all the things that got a label, the part that really deserves it. 51 right out of 74 is 69% (D-500).

**Free piece**: A piece you can take without losing as much in return. "Missed free piece" is the label for not taking it (D-502).

**Even trade**: Both sides lose pieces of the same value, like a rook for a rook.

**Win that slipped**: A game in which you had a win chance of 80% or more at some point and didn't win (D-510).

**Repeat check**: The engine searches only the positions that two or more of your games share, so Deja vu knows your repeated mistakes without a full analysis (D-520).

**AbortController**: A browser object with a signal that says "stop". Code that runs for long gets the signal and ends when it fires. The repeat check and the analysis stop this way.

**Costly habit**: A move that loses only 5 to 10 points of win chance, but that you play every time in the same opening position. The Openings page adds the losses up (D-523).

**Two-step scan**: The analysis searches every position quickly, and searches again to the full depth only around moves that change the win chance (D-524).

**Win it back**: The exercise in which you play on from a game that you were winning and didn't win. Stay winning for 10 moves against Stockfish (D-525).

**Slip**: In "Win it back", a move after which your win chance is under 70%. The piece goes back and you try again.

**Hysteresis**: Two limits instead of one, so a value close to the line doesn't switch back and forth. A win starts counting at 80% and is only lost below 70% (D-525).

**Half-life**: The time after which something counts half. A new puzzle has a half-life of 100 games (D-526).

**`visibilitychange`**: The event a browser sends when a tab is hidden or comes back. The app uses it to notice that you came back to a tab that stayed open (D-527).

**Compound index**: An index on two or more fields together. A row without one of the fields is not in it. The browser's database finds games with named tactics that way (D-532).

**Backpressure**: What happens when work comes in faster than it gets done. Here reports were asked for faster than the worker could make them, so they rest between two runs now (D-533).

**`key` (React)**: The name by which React recognizes a component. With a new key it throws the old one away and builds another, with its scroll position and open boxes gone (D-531).

**Usual mistake**: The wrong move that costs you the most in a position, of those that went wrong again and again. Every entry of Deja vu is about one (D-529).

**ARTEX**: An open-source AI tool that tests websites for security holes by itself. Criminals use it too.

**Probing**: Trying many addresses and inputs to find a weak spot. It shows as many 400, 403 and 404 answers (D-541).

**Credential stuffing**: Trying emails and passwords that leaked from one website on all others.

**k-anonymity**: Asking in a way that fits many, so nobody can tell which one you meant. We send 5 characters of a hash (D-542).

**PKCE**: A secret that the browser makes at the start of an OAuth login and shows at the end. A stolen code is useless without it (D-544).

**Nonce**: A random value that is used once. The Google login gets it back in the answer and compares it.

**Supply chain attack**: Hacking a package that many projects install, instead of the projects themselves.

**Prompt injection**: Text in a web page or an issue that tries to give orders to an AI that reads it.

**Seed data**: Data that ships with an app so that it isn't empty at the first start. Our demo file is seed data (D-570).

**CC0**: The author gives up all rights. Anyone may use the data for anything, without asking. The Lichess game database is CC0.

**Anonymize**: Taking out what says who somebody is. Names are not enough: links and exact dates also lead back to a person.

**Derived data**: Data that can be worked out from other data. Mistakes are derived from engine numbers. Ship or save the source, and the rest can be made again.

**Progressive disclosure**: Showing the few things most people need, and the rest one click away. The More menu does it (D-572).

**CSS specificity**: The rule that decides which style wins when two fit the same element. A selector with more classes beats one with fewer.

**Preview (Vercel)**: A test copy of the API that Vercel builds for each branch. Ours gets no database, so it builds but can't start (D-590).

**Expand and contract**: Changing a database in small steps that old and new code can both live with: first add, then move, and remove only at the end.

**Sequence diagram**: A drawing of who sends what to whom, in order of time from top to bottom. See note 118.

**Good move (for a puzzle)**: A move that loses less than 10 points of win chance against the best one. A mistake with one to three of them becomes a puzzle (D-550).

**Engine pool**: A few engines that share one list of jobs. The next free one takes the next job (`engine/pool.ts`).

**Proof (of a tactic)**: What a detector found: the piece that attacks, the pieces it attacks, and their squares. The explanation is written from it (D-552).

**Single source of truth**: One place owns a piece of data, and everything else reads it there. The saved analysis is that for engine scores (D-551).

**Action**: A small object that says what happened, like `{ type: 'hinted' }`. A reducer turns it into a new state (note 111).

**Pure function**: A function that only looks at its inputs and changes nothing else. The same inputs always give the same result, so it is easy to test.

**Reducer**: A function that takes the state and an action and returns the next state. React's `useReducer` runs it (D-553).

**PWA (progressive web app)**: A website that can be installed. It has an icon and a window of its own, and opens without internet (note 120).

**Web app manifest**: A JSON file that tells the browser what an installed site is called and looks like (`manifest.webmanifest`).

**Maskable icon**: An app icon with room around the picture, so Android can cut it into any shape.

**Standalone**: How an installed web app runs: in its own window, without the browser's address bar.

**Screen Wake Lock**: A browser feature that keeps the screen on while a page asks for it. We use it on phones during an analysis (note 121).

**Page lifecycle, frozen page**: A phone stops all code of a page that is not in sight, and later goes on or throws the page away. Our analysis survives both (note 121).

**bytea**: The Postgres type for raw bytes. We keep a game's packed engine results in it (note 122).

**Deflate**: The method behind zip and gzip. It replaces repeated text with short references. Engine lines repeat a lot, so they shrink to about a quarter.

**Zip bomb**: A small packed file that unpacks to something huge and fills the memory. Our server never unpacks what a visitor packed.

**Share target**: An app that the phone offers when you press Share. A website can be one after it is installed (note 123).

**Web Push**: A message from a server to a website that is closed. It goes through the maker of the browser, and a service worker shows it (note 124).

**Push service**: The server of a browser's maker that keeps a line open to your device. Chrome uses Google's, Firefox uses Mozilla's.

**VAPID**: The rule for signing a push message. The push service checks the signature, so only the site you allowed can send to you.

**SSRF (server-side request forgery)**: A visitor gives your server an address, and your server calls it, maybe one that only the server can reach. We only call addresses on a short list.

**scrypt**: A slow way to make a key from a secret. Slow on purpose: trying out many secrets then takes too long.

**Schedule (cron)**: A list of times at which a program starts by itself. `0 * * * *` means at minute 0 of every hour.

**Jitter**: A small random delay. Vercel spreads the starts of all its customers over 15 minutes, so they don't all come at once.

**Cold start**: A start from nothing, when the app was closed and nothing is in memory. On a phone most starts are cold.

**CloseWatcher**: A browser feature that tells the page about Back on a phone or Escape on a keyboard while something is open, so that closes and not the page (note 127).

**svh**: A hundredth of the window's height while the phone's address bar is in sight. `vh` counts without the bar, so things of `100vh` are cut off at first.

**Breakpoint**: The window size at which a page changes its layout. In CSS it is a media query, for example `(max-height: 30rem)`.

**useDeferredValue**: A React function that lets a part of the page lag behind. The Games page draws 40 lines first and the rest when there is time (D-628).

**Null move**: Letting one side pass, to see what the other side threatens. Chess doesn't allow it, but an engine can try it. We find threats of checkmate with it (D-627).

**CRDT (conflict-free replicated data type)**: Data with a rule that makes one version out of two, where neither the order nor a repeat changes the outcome. All devices end up the same, and nobody has to ask who was first (D-629, note 128).

**Commutative**: The order doesn't matter: 3 + 7 is 7 + 3. **Associative**: it doesn't matter which two come first: (1 + 2) + 3 is 1 + (2 + 3).

**Delta**: Only what changed, and not the whole thing again. A finished drill puts a delta with this one drill into the sync queue.

**jsonb**: The type in Postgres for a column with JSON in it. The database checks it and can change one key: `data - 'x'` takes the key `x` out.

**Property test**: A test that doesn't check single examples. It makes up many random ones and checks a rule that must hold for all of them, like "the order doesn't matter".

**Differential testing**: Giving the same input to two programs that should agree, and comparing what they say. Our quick reader of positions and chess.js read the same games, and every key must be the same (D-632, note 130).

**Random test (fuzzing)**: Feeding a program with random input to find cases nobody thought of. Our random games have four queens and castling in the middle of a fight.

**SAN (Standard Algebraic Notation)**: The way people write moves. "Nf3" names the piece and the target, not where the piece came from, so you need the position to read it. Engines write "g1f3", with start and target.

**Disambiguation**: The extra letter in a move when two pieces could go to the same square: "Nbd2" is the knight from the b file. It is left out when one of the two is pinned.

**Fallback**: The slower or simpler way that takes over when the first one can't do it. `quickKeys` gives a game it doesn't understand to chess.js.

**Contention**: Several programs want the same thing at once, here the processor of a phone. Each gets a part, so the one you wait for is slow (D-633, note 131).

**Preemption**: Stopping work in the middle because something more important came. Our background engines stop when you move a piece.

**Speculative work**: Doing something before anybody asks, because it will probably be needed. While you think, the engine searches the position after the right move (D-635).

**Hash table (of an engine)**: Where Stockfish keeps the positions it has seen. A search that was stopped is quick the second time because of it.

**content-visibility**: A CSS rule that lets the browser skip what is off the screen until you scroll to it (D-637).

**Lie-fi**: A connection that looks fine and carries nothing, as with Wi-Fi without internet. Worse for an app than no connection, because every request waits (D-651, note 141).

**Cache first**: Take the saved copy and don't ask the site at all. Right for files that never change under the same version.

**Repeats**: Puzzles you did before that are due again. They have a session of their own, so the normal queue only shows new ones (D-652).

**Weight (Deja vu)**: How far up a repeated mistake belongs: what it loses each time, how often, how recently, and your own results with it (D-658).

**Early trifle**: A small slip in the first 5 moves that doesn't hurt your results. Only the Openings page lists it (D-657).
