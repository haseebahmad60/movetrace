# Chess training app: project plan

Dec 15, 2026 · @Haseeb Ahmad

## What we are building

A web app that imports a player's Chess.com and Lichess games, analyzes them with Stockfish on the player's own device, and trains them on the mistakes they keep repeating. A mobile app comes after the web version works.

The headline idea is pattern tracking: the app finds positions and mistake types that recur across hundreds of games, turns them into puzzles and lessons, and then shows whether those mistakes become rarer in new games.

### Functional requirements

1. Import games by username from Chess.com and Lichess, with more than one account per platform, filtered by time control and date.
2. Analyze each game with Stockfish in a background worker, and score mistakes by the drop in win probability, not raw centipawns.
3. Mark blunders, mistakes and missed wins. Skip positions that were already decided (beyond about +6 or -6).
4. Tag each mistake by game phase, motif, color, time control and clock time left.
5. Detect repeated positions and pawn structures, and show the player's history in them (the "deja vu" feature).
6. Build puzzles from serious mistakes and missed wins, weighted by how much damage the mistake did.
7. Offer two puzzle orders: shuffled (no two puzzles from the same game close together) and grouped by game.
8. Schedule puzzles with spaced repetition, accept every move that keeps the result (narrowed on Dec 23 to moves about as good as the best one, D-190), and retire puzzles after repeated success.
9. Track each mistake pattern's rate per 100 games over time, with streak counters.
10. Build lessons from the player's top recurring patterns (after the MVP).
11. Let a user create an account so their progress syncs between devices.

### Non-functional requirements

- Engine analysis never runs on our server. This keeps hosting near free and keeps games on the user's device.
- Analysis of 100 rapid games should finish in under 15 minutes on a normal laptop, and the UI must stay responsive while it runs.
- Importing must respect the Chess.com and Lichess API rate limits.
- The core chess logic is written once in TypeScript and shared by the web app, the API and the future mobile app.
- The project is open source under GPL-3, because Stockfish and chessground are GPL-3.

### Constraints

- One developer with limited time, working alongside university courses.
- Hosting must fit free tiers for the first version.
- You are rated about 1650 to 1700 on Chess.com, so you are also the first test user.

## Your starting point

Your design and web courses went well, and your programming fundamentals are the weak spot. That shapes the plan: you build the core chess logic yourself to strengthen exactly those fundamentals, and let Claude Code handle UI and setup work. Grades only show exam results, so tell me where they don't match what you can actually do.

| Area | Courses (grade) | What it means for this project |
| --- | --- | --- |
| Web development | Web Technologies (A-), HCI and Computer Graphics (B+) | You can start on the frontend quickly. You know basic TypeScript; React is new, so phase B starts with the Learn section on react.dev. |
| Design and requirements | Software Requirement Engineering (A), Software Design and Architecture (B), Software Engineering (B-) | You can write requirements and read architecture diagrams. This project gives you a real system to apply them to. |
| Programming fundamentals | Programming Fundamentals (C+), Object Oriented Programming (C-) | The biggest gap, and the one interviews test most. The pattern detection and puzzle scheduler will be your OOP and clean-code practice. |
| Data structures and algorithms | Data Structures (B-), Design and Analysis of Algorithms (B), Discrete Structures (C-) | Enough to start. Position hashing, trees for the opening repertoire and priority queues for spaced repetition will push you further. |
| Databases | Database Systems (B-) | You know SQL basics. Schema design, indexes, migrations and an ORM are what you'll add. |
| Networks and low level | Computer Networks (B-), Computer Organization and Assembly Language (A), Digital Logic Design (B+) | Useful background for HTTP, caching and why WASM and Web Workers behave the way they do. |
| Writing | Technical and Business Writing (A), Expository Writing (A) | A real strength. Good README files and design notes set a portfolio apart. |
| This semester (Fall 2026) | Software Quality Engineering, Information Security, Software Re-Engineering, Software Project Management, Machine Learning Fundamentals | Each maps to the project: testing, auth and security, refactoring, planning, and later the Maia models. |

No course has covered cloud deployment, Docker, CI/CD or mobile development yet. The plan teaches those as the project needs them.

## Technology stack

The stack is TypeScript end to end: React with Vite for the web app, Stockfish WASM in a Web Worker for analysis, IndexedDB for local game storage, and a small Node.js API with PostgreSQL for accounts and progress sync. Every choice below was made for this app's needs first, then for what it teaches you and how often it shows up in job posts.

| Decision | Pick | Why it fits this app | Main drawback | Alternatives and why not | What you learn |
| --- | --- | --- | --- | --- | --- |
| Language | TypeScript everywhere | One language for web, API and the future mobile app, so the chess logic is written once | Type errors slow you down at first | JavaScript (no types, harder to refactor); Python for the API (a second language to maintain) | Static typing, which [48.8% of professional developers](https://survey.stackoverflow.co/2025/technology/) use |
| Frontend | React + Vite, single-page app | All the heavy work runs in the browser, so there's nothing to render on a server | You set up routing and data fetching yourself | Next.js (server rendering this app doesn't need, more moving parts); Vue or Svelte (fewer jobs in Pakistan) | Components, state, hooks, the most common frontend skill |
| Chess logic and board | chess.js + chessground | chess.js handles rules and PGN; chessground is the board Lichess uses | chessground is GPL-3 and needs a thin React wrapper | react-chessboard (easier, MIT, but less polished); writing your own (no value here) | Working with third-party libraries and licenses |
| Engine | Stockfish WASM in a Web Worker | Runs on the user's device, free to host, private | Slower than native; multi-threaded mode needs two special HTTP headers (COOP and COEP) | Server-side analysis (costs money per game); Lichess cloud eval (only covers positions already in its cache) | Web Workers, WASM, message passing, background jobs |
| Local storage | IndexedDB through Dexie | Holds thousands of games and analysis results in the browser | Data lives in one browser until synced | localStorage (about 5 MB and blocks the page); SQLite WASM (heavier setup) | Client-side databases and offline-first design |
| Backend | Node.js + Fastify + Zod | Small API for accounts, sync and stats; Fastify has validation and logging built in | Smaller community than Express | Express (more common but you add validation and logging yourself); NestJS (too much structure for one developer); Django or FastAPI (second language) | REST APIs, validation, error handling, logging |
| API style | REST, documented with OpenAPI | A few clear resources: users, accounts, patterns, puzzle reviews | More endpoints than GraphQL for nested data | GraphQL (overkill here); tRPC (ties the mobile app to the same stack) | HTTP methods, status codes, versioning, the most asked API topics |
| Database | PostgreSQL on Neon + Drizzle ORM | Relational data with clear links between users, accounts, games and patterns | Schema changes need migrations | Prisma (more popular, but hides the SQL you need to practise); MongoDB (relations are the point here) | Schema design, joins, indexes, migrations. PostgreSQL is the most used database at [58.2% of professionals](https://survey.stackoverflow.co/2025/technology/) |
| Auth | Email and password, argon2 hashing, server sessions in httpOnly cookies | Simple, secure, and you build it yourself alongside your Information Security course | You handle password resets and session expiry | JWT (hard to revoke); Clerk or Auth.js (hides what interviews ask about); Lichess OAuth (add later as a second login) | Hashing, sessions, cookies, CSRF, authorization checks |
| Repo layout | pnpm workspaces monorepo: packages/core, apps/web, apps/api | Shared chess logic lives in one package used by all apps | Some setup work up front | Separate repos (duplicated code, version drift) | Modular design and package boundaries |
| Testing | Vitest for core and API, Playwright for a few end-to-end flows | packages/core is pure logic, so it is easy to test heavily | Writing tests takes time | Jest (slower with Vite) | Unit, integration and end-to-end testing, ties into your SQE course |
| CI/CD | GitHub Actions | Lint, type check and tests on every pull request, deploy on merge to main | YAML debugging | GitLab CI (fine, but your code is on GitHub) | Pipelines, the DevOps basics most job posts assume |
| Hosting | Cloudflare Pages (web), Render (API), Neon (database), Docker for local dev | Free tiers cover the first version; Pages lets you set the COOP and COEP headers | Free tiers sleep or have limits, and their terms change | Vercel (also fine); a VPS (more ops work than you have time for) | Deployment, environment variables, containers. Docker is used by [73.8% of professionals](https://survey.stackoverflow.co/2025/technology/) |
| Mobile (later) | React Native with Expo, reusing packages/core | The same TypeScript logic, with Stockfish running natively | Native engine setup takes some work | Flutter (rewrite everything in Dart); a PWA (weaker engine performance on phones) | Cross-platform mobile development |

Caching with Redis, a job queue and GraphQL are left out on purpose. Nothing in the MVP needs them, and adding them would cost weeks.

### Final stack

TypeScript, React + Vite, chess.js, chessground, Stockfish WASM in a Web Worker, Dexie (IndexedDB), Node.js + Fastify + Zod, PostgreSQL + Drizzle, session auth with argon2, Vitest and Playwright, GitHub Actions, Cloudflare Pages + Render + Neon, and Expo for mobile later. It fits because the expensive part (analysis) runs free on the user's device, the server stays small enough for one person to understand completely, and almost every piece appears in the most used tools on the 2025 Stack Overflow survey.

## Architecture

The browser does the heavy work and the server stays small: games come straight from Chess.com and Lichess into IndexedDB, a Web Worker analyzes them with Stockfish, and only the results (mistakes and puzzle progress) go to the API.

*Diagram: Analysis runs in the browser; the server only syncs progress (system architecture · browser, API, database)*

The worker keeps the UI responsive while Stockfish runs. The shared packages/core module, which holds the classifier, position keys and puzzle scheduler, is imported by the worker, the UI and the API, so the same rules apply everywhere.

### How a game moves through the system

1. The UI asks Chess.com or Lichess for new games and saves them to IndexedDB.
2. The UI sends each unanalyzed game to the worker as a job.
3. The worker runs Stockfish on every position, classifies mistakes, tags them, and saves the evaluations.
4. New mistakes go into the sync queue, and the sync client posts them to the API when online.
5. The API checks the session, validates the request with Zod, and writes to PostgreSQL in one transaction.
6. Pattern stats (deja vu, rates per 100 games) are SQL queries on the server, so they work on any device the user logs in from.

### Security, errors and performance

- Every API route checks the session and that the requested data belongs to that user. Checking ownership on every query is the authorization bug interviewers ask about most.
- Request bodies are validated with Zod; invalid input gets a 400 with a clear message, never a stack trace.
- Fastify's built-in logger records each request with an id, so a bug report can be traced.
- Login and signup are rate limited, and passwords are hashed with argon2.
- Imports space out their API calls to stay inside Chess.com and Lichess rate limits.
- Scaling: the API is stateless, so a second instance can be added behind a load balancer. With analysis on users' devices, one small instance should be enough for a long time.

## Database design

Data is split in two. The browser keeps the heavy data (full PGNs and per-move engine evaluations) in IndexedDB. PostgreSQL keeps only what has to follow the user between devices: the account, linked chess usernames, game metadata, the mistakes found, and puzzle progress. A game's PGN can always be downloaded again from Chess.com or Lichess, so the server never stores it.

### PostgreSQL tables

| Table | Key columns | Relationships and indexes |
| --- | --- | --- |
| users | id (uuid, PK), email (unique), password\_hash, created\_at | One user has many chess\_accounts, sessions and puzzle\_reviews |
| sessions | id (random token, PK), user\_id, expires\_at | FK to users; index on user\_id; expired rows deleted by a daily job |
| chess\_accounts | id, user\_id, platform (chesscom or lichess), username, last\_synced\_at | FK to users; unique on (user\_id, platform, username) |
| games | id, account\_id, platform\_game\_id, played\_at, time\_control, color, result, opening\_eco, analyzed\_at | FK to chess\_accounts; unique on (account\_id, platform\_game\_id) so a re-import never duplicates a game |
| mistakes | id, game\_id, ply, fen\_before, played\_move, best\_move, win\_pct\_before, win\_pct\_after, kind (blunder, mistake or missed\_win), phase, clock\_seconds, position\_key, structure\_key | FK to games; indexes on position\_key and structure\_key for the deja vu lookups |
| tags | id, name, category (motif or strategic) | Fixed list: fork, pin, back\_rank, hanging\_piece, bad\_trade and so on |
| mistake\_tags | mistake\_id, tag\_id (composite PK) | Many-to-many between mistakes and tags |
| puzzle\_reviews | id, user\_id, mistake\_id, due\_at, interval\_days, ease, success\_streak, retired | FKs to users and mistakes; index on (user\_id, due\_at) so "what's due today" is one fast query |

One more table, puzzle\_attempts (id, user\_id, mistake\_id, solved, seconds\_taken, attempted\_at), logs every attempt. puzzle\_reviews holds the current schedule; puzzle\_attempts is the full history that stats, streaks and later gamification are built from. Adding it now costs almost nothing, while adding it later would mean losing all earlier history.

position\_key is the FEN with the move counters removed, so the same position reached on different moves matches. structure\_key is built from the pawns only, so the same pawn structure matches even when the pieces differ.

The schema is in third normal form. Tags sit in their own table instead of a text column on mistakes, because the weakness report counts mistakes per tag, and a join on a small table does that cleanly.

### The query behind deja vu

This is the kind of SQL you should be able to write and explain in an interview:

```sql
SELECT m.position_key,
       COUNT(*) AS times_wrong,
       COUNT(DISTINCT m.game_id) AS games
FROM mistakes m
JOIN games g ON g.id = m.game_id
JOIN chess_accounts a ON a.id = g.account_id
WHERE a.user_id = $1
GROUP BY m.position_key
HAVING COUNT(*) >= 3
ORDER BY times_wrong DESC
LIMIT 20;
```

### IndexedDB stores (in the browser)

| Store | Holds | Key |
| --- | --- | --- |
| games | Full PGN, clock times, metadata | platform + platform\_game\_id |
| evals | Engine evaluation and best move for every ply | game id + ply |
| syncQueue | Mistakes and puzzle results not yet sent to the server | auto-increment id |

The syncQueue means the app works offline. Results are saved locally first and sent to the API when a connection is available.

## Tools and workflow

You work in VS Code with Claude Code in the terminal, one small feature per branch, and nothing merges until you can explain it. Keep the project on the D drive (for example D:\\Projects\\chess-trainer), since C is low on space.

### Tools

- Node.js LTS, pnpm, Git and GitHub
- VS Code with the ESLint, Prettier and Vitest extensions
- Docker Desktop, for a local PostgreSQL that matches production
- Claude Code as the main coding assistant
- Bruno or Postman for testing API endpoints by hand
- Drizzle Studio for looking at the database

### How each feature is built

1. Write a short design note in docs/ first: what the feature does, the data it touches, the edge cases. Two or three paragraphs is enough.
2. Ask Claude Code to review the note and point out problems. Decide the approach yourself.
3. Write the core logic yourself (see the division of work below). Ask Claude Code for hints, not full code.
4. Let Claude Code write the UI, boilerplate and tests around it, in small steps you review.
5. Read every diff before committing. If you can't explain a line, ask Claude Code to explain it, then rewrite it in your own words.
6. Open a pull request, let CI run, and merge only when it is green.
7. Add one paragraph to docs/decisions.md: what you chose and why. This becomes your interview material.

### A CLAUDE.md file in the repo

Put a CLAUDE.md file at the root telling Claude Code how to work with you: explain before implementing, never write files in packages/core/src/analysis without being asked, keep changes small, and stop after each step for review. Claude Code reads this file every session, so you only have to say it once.

## MVP scope and roadmap

The MVP is import, analysis, puzzles from your own mistakes, and the deja vu view, delivered as a public demo around April 18. That assumes 10 hours a week, no project work from Dec 29 to Jan 16 because of exams, and the first week of phase B spent learning React. Weeks where you have more free time pull the date earlier.

*Diagram: Public demo by mid-April at 10 hours a week (roadmap · 4 phases, 3 gates)*

Each gate is a check you must pass before moving on. If analysis of 100 games takes much longer than 15 minutes, fix that before building on top of it.

### In the MVP

- Import from Chess.com, several accounts, time control filter
- Stockfish analysis in a Web Worker with win-probability scoring
- Blunders, mistakes and missed wins, skipping decided positions
- Phase, clock and three or four motif tags (hanging piece, fork, missed mate, back rank)
- Puzzles weighted by severity, shuffled or grouped by game, with spaced repetition and more than one accepted answer
- Deja vu: repeated positions and pawn structures with your record in them
- Accounts and sync, so progress survives a cleared browser

### After the MVP, in order

1. Streak tracker and rate per 100 games
2. Mistake fingerprint landing page
3. Lessons built from recurring patterns
4. Gamification
5. Lichess import and Lichess login
6. Opponent-threat puzzles, conversion and defense trainers
7. Maia "findable at my level" filter
8. Mobile app with Expo

The streak tracker comes straight after deja vu because it reuses the same mistakes data, should take about a week, and is the first proof that the training works. The fingerprint is mostly a new page over queries you'll already have.

### Planned for later, designed in now

- **Gamification:** XP for solved puzzles, a daily training streak, levels, and badges for breaking a mistake pattern (for example, 20 games without missing a back-rank threat). The MVP already logs every puzzle attempt in its own table, so XP and badges can be calculated later from that history, including work done before gamification existed.
- **Buy Me a Coffee:** a link to your Buy Me a Coffee page in the footer and on the settings page. Payment happens on their site, so the app handles no money and needs no backend work. It goes in during phase D.

## Skills and the job market

Junior postings in Pakistan mostly ask for JavaScript web development (React, sometimes Next.js), one backend stack (Node.js, Python, .NET or PHP) and REST APIs, and this project covers the JavaScript and Node.js path. Of 14 junior and intern listings on [Indeed Pakistan](https://pk.indeed.com/q-junior-software-developer-jobs.html), 8 were in Lahore. They named React, Next.js, FastAPI, Python with REST APIs, .NET and PHP. One Lahore internship asks for Next.js and for reviewing and debugging code written by Claude Code, so knowing how to check AI-written code is already a hiring skill. Worldwide, the [2025 Stack Overflow survey](https://survey.stackoverflow.co/2025/technology/) shows Node.js (49.1% of professionals) and React (46.9%) as the top web technologies, PostgreSQL as the top database, and AWS (45.9%) as the most used cloud.

One search page is thin evidence. Before you apply anywhere, read 15 to 20 full job descriptions from the companies you want and note what repeats.

### Essential for this project

- TypeScript and React
- Node.js, REST API design, HTTP status codes, validation and error handling
- SQL: joins, GROUP BY, indexes, transactions, migrations
- Authentication: password hashing, sessions, cookies, authorization checks
- Git with branches and pull requests
- Unit and integration testing

### Learn alongside it

- Docker basics: an image for the API, Postgres in docker-compose
- GitHub Actions CI
- Web performance: Web Workers, keeping the main thread free
- Basic system design vocabulary: caching, rate limiting, queues, horizontal scaling (you'll use rate limiting for real when importing games)
- Data structures and OOP practice, through LeetCode-style problems twice a week. Interviews in Pakistan still lean heavily on these, and they are your weakest grades

### Safe to postpone

- Kubernetes, microservices and message brokers
- GraphQL
- AWS certifications (deploying this project already teaches the basics)
- Redis, until a real performance problem shows up
- Mobile, until the web app is finished

### What will make this project stand out

- A live demo anyone can try with their own username
- A README with an architecture diagram, the decisions log, and a short screen recording
- Real test coverage on packages/core, with a CI badge
- A blog post or LinkedIn write-up of one hard problem you solved, such as detecting repeated pawn structures
- Being able to explain, without notes, why analysis runs in the browser and what that trades away

## Who writes what

You write the parts that are the app's real logic and the parts interviews ask about; Claude Code writes setup, UI and repetitive code. The rule of thumb: if a bug in it would make the app give wrong chess advice or leak a user's data, you write it.

| Part | Who writes it | Why |
| --- | --- | --- |
| Mistake classifier (win probability, severity, missed wins, skipping decided positions) | You | The heart of the app, and pure logic you can unit test |
| position\_key and structure\_key builders, deja vu lookup | You | Your headline feature; good hashing and data structures practice |
| Puzzle scheduler (shuffle with same-game gaps, severity weighting, spaced repetition) | You | Algorithms and OOP practice, easy to explain in interviews |
| Database schema and migrations | You design, Claude Code helps write | Schema design is an interview topic; the migration syntax isn't |
| Auth: hashing, sessions, authorization checks | You, with Claude Code reviewing | Security code you must understand line by line |
| API route handlers and validation | Together: you write the first two, Claude Code follows your pattern | Learn the pattern once, then save time |
| Motif detectors (fork, pin, hanging piece and so on) | You write two, Claude Code drafts the rest for your review | Repetitive once the first ones exist |
| Stockfish Web Worker wrapper | Claude Code writes, you study it | Fiddly plumbing, but you should understand the message flow |
| Chess.com and Lichess import clients | Claude Code writes, you add rate limiting yourself | Mostly boilerplate except the rate limiting |
| React components, layout, styling | You first, then Claude Code | You're new to React, so you build the first two screens yourself; after that it's repetitive |
| Monorepo, Vite, ESLint, Docker and CI config | Claude Code | Setup you need to read once, not memorize |
| Tests | Claude Code drafts, you add edge cases | You decide what must be tested |
| README, design notes, decisions log | You | Your own words, and your writing is strong |

Keep a list in docs/understand.md of concepts you hit and couldn't explain, such as event loops, CORS or database transactions. Review it weekly. That list is your interview prep.

## Learning resources by phase

Learn each topic right before you need it: watch the part that covers your next task, then build it the same day. Watching a whole 16-hour course first means forgetting most of it before you use it.

### Phase A: Dec 15 to Dec 28 (light, exams are close)

- [Total TypeScript beginner tutorial](https://totaltypescript.com/tutorials/beginners-typescript), free interactive exercises with short videos by Matt Pocock. Keep his free [Total TypeScript Essentials book](https://www.totaltypescript.com/announcing-a-free-book-a-course-a-huge-price-cut) as a reference.
- [GitHub Actions tutorial](https://www.youtube.com/watch?v=R8_veQiYBjI) by TechWorld with Nana, 32 minutes, enough to set up CI.

### Phase B: from Jan 17

- The official React docs, [react.dev/learn](https://react.dev/learn). Start here; it is the most up to date.
- [Bob Ziroll's React course on freeCodeCamp](https://www.freecodecamp.org/news/learn-react-2024/), 16 hours. Use it when the docs feel too dry, one section at a time.
- [Full Stack Open](https://fullstackopen.com/en), a free University of Helsinki course. Parts 0 to 2 cover React, and part 9 covers TypeScript.
- [Chess Web Programming, part one](https://lichess.org/ublog/8ZKpwJU8/redirect), a Lichess blog post that sets up a board with react-chessboard and chess.js. We use chessground instead, but the chess.js parts carry over.

### Phase C: from Feb 15

- [Full Stack Open](https://fullstackopen.com/en) parts 3 and 4 (Node.js backend, testing, user login) and its PostgreSQL part.
- [Learn PostgreSQL](https://www.youtube.com/watch?v=qw--VYLpxG4) by Amigoscode on freeCodeCamp, about 4 hours 20 minutes.
- [Relational database design](https://www.freecodecamp.org/news/learn-relational-database-design/) on freeCodeCamp, 6 hours, including indexes and normalization. Watch this one in pieces; it fills your Database Systems gap.

### Phase D: from Mar 22

- [Docker tutorial for beginners](https://classcentral.com/course/youtube-docker-tutorial-for-beginners-full-course-in-3-hours-108867) by TechWorld with Nana, about 3 hours.
- [Full Stack Open](https://fullstackopen.com/en) part 11, CI/CD.

## Decisions and open questions

- Time: 10 hours a week during the semester, more in free weeks
- Exams run Dec 31 to Jan 16, so project work stops Dec 29 to leave room for revision
- React is new to you and you know basic TypeScript
- The MVP imports from Chess.com only; Lichess import and login come later
- After deja vu, the streak tracker comes first, then the mistake fingerprint
- Gamification and a Buy Me a Coffee link are planned for later

* [ ] Project name and domain
