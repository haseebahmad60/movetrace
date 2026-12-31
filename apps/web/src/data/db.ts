import Dexie, { type EntityTable, type Table, type Transaction } from 'dexie';
import {
  maxPuzzleMoves,
  type ErrorTactics,
  readClocks,
  renewMistakeMotifs,
  retagMotifs,
  type MistakeKind,
  type Game,
  type Mistake,
  type PositionAnalysis,
  type ReviewPosition,
  type ReviewState,
  type TimeClass,
} from '@movetrace/core';

/** A Chess.com account the user imports from. */
export interface Account {
  /** "chesscom:<lowercase username>" */
  id: string;
  platform: 'chesscom';
  username: string;
  /** When an import last finished. Null when none has. */
  lastImportedAt: number | null;
  /**
   * Per time control: every game up to this moment is imported (D-087). "Import newest
   * games" starts here. Missing on accounts from before Dec 22, 2026; the newest stored
   * game stands in (see coveredUntil in importer.ts).
   */
  importedUntil?: Partial<Record<TimeClass, number>>;
  /** The account of the demo games, or of the sample games before D-570: not the visitor's own. */
  sample?: boolean;
}

/** Engine output for every position of one game. Heavy, so it lives only in the browser. */
export interface GameAnalysis {
  gameId: string;
  /** The depth around every move that changed the win chance. The rest got a quick look (D-524). */
  depth: number;
  positions: PositionAnalysis[];
  analyzedAt: number;
  ms: number;
  /**
   * Set when the mistakes here were replaced by those of a newer analysis, made on another
   * device at this moment (D-273). The positions are still this device's.
   */
  supersededAt?: number;
  /** The engine knew the moves before each position (D-274). Missing on older analyses. */
  history?: true;
}

export interface StoredMistake extends Mistake {
  /** "<gameId>:<ply>" */
  id: string;
  /**
   * The Chess.com account it is from, on mistakes that came from the server (D-361): their
   * game may not be in this browser. Missing on the others, where the game says it.
   */
  account?: string;
}

/**
 * A puzzle's schedule in this browser. `revision` is the server's version it was built on
 * (D-261), missing until the server has it. review() keeps it, so it stays the last version
 * this browser saw while the player goes on practicing.
 */
export interface StoredReview extends ReviewState {
  revision?: number;
}

/** One try at one puzzle. Kept forever: stats and later gamification are built from it. */
export interface PuzzleAttempt {
  id?: number;
  puzzleId: string;
  solved: boolean;
  secondsTaken: number;
  attemptedAt: number;
  /**
   * Player moves completed (D-057). Missing on attempts saved before Dec 17, 2026 and on
   * attempts restored from the server or old backups; the puzzle's length stands in.
   */
  moves?: number;
  /**
   * The puzzle as it was at this attempt (D-074): kind, length (maxPuzzleMoves), whether a
   * hint or second try was used, and its difficulty rating. XP and rating history read
   * these instead of the mistakes table, which changes with every reanalysis. Missing on
   * attempts saved before D-074 whose mistake was already gone.
   */
  kind?: MistakeKind;
  length?: number;
  usedHelp?: boolean;
  puzzleRating?: number;
}

/**
 * The position key (FEN without move counters) before every ply of a game.
 * Replaying a PGN with chess.js is the slow part of deja vu (about 5 ms a game, so
 * 10 seconds for 2,000 games), so each game is replayed once and the keys kept here.
 */
/**
 * What the review page knows on top of a game's analysis (D-551): the engine's second choice
 * where the move could be brilliant or great, by position. The scores are in the analysis only,
 * so a move has the same numbers everywhere. A cache: it can always be made again, so it is not
 * synced or backed up. Rows from before D-551 have no `seconds`; what else is in them is not used.
 */
export interface SavedReview {
  gameId: string;
  /** The analysis these belong to. After a new analysis they are asked again. */
  analyzedAt?: number;
  seconds?: ReviewPosition['second'][];
  /** The deep scan, if you asked for one (D-370). It never feeds the stats or the puzzles. */
  deep?: DeepScan;
}

/**
 * The brilliant moves of an analyzed game, by either player (D-645). A cache like SavedReview:
 * each device works them out for itself, so they are not synced or backed up.
 */
export interface BrilliantMoves {
  gameId: string;
  /** The analysis they belong to. After a new analysis they are looked for again. */
  analyzedAt: number;
  plies: number[];
  /** The second choice at every sacrifice, by ply. The review uses the same ones. */
  seconds: Record<number, ReviewPosition['second']>;
}

export interface DeepScan {
  depth: number;
  positions: ReviewPosition[];
  createdAt: number;
}

/** The rules the saved tactics follow: 2 is since D-500 and D-502. */
export const TACTIC_RULES = 2;

export interface GameKeys {
  gameId: string;
  keys: string[];
  /**
   * The tactics in both players' errors, for the comparison with opponents (D-250), and the
   * analysis they were read from. A cache like the keys: it can always be made again.
   */
  tactics?: { analyzedAt: number; byPly: ErrorTactics; rules?: typeof TACTIC_RULES };
}

/**
 * A position from two or more games, or the one after a move played there, searched on its own
 * (D-520). Deja vu and Openings use it for games that aren't analyzed. A cache: it can always
 * be made again, so it is not synced or backed up.
 */
export interface PositionEval extends PositionAnalysis {
  /** The position key: the FEN without its move counters. */
  key: string;
  /** The account has it, so the player's other devices get it (D-631). */
  shared?: boolean;
}

/** A small key-value store for user settings, such as the daily goal. */
export interface Setting {
  key: string;
  value: unknown;
}

/** Things to send to the server when online (filled in Phase C). */
export interface SyncItem {
  id?: number;
  kind: string;
  payload: unknown;
  createdAt: number;
}

/** A game whose engine results the server has and this browser doesn't, or not yet (D-612). */
export interface ServerAnalysis {
  account: string;
  platformGameId: string;
  analyzedAt: number;
}

/**
 * What a big sum said last time, so a page has something to show at once (D-620). A cache: it
 * is not synced or backed up.
 */
export interface SavedAnswer {
  /** The job and the account it is about. */
  key: string;
  /** Another version of the app may give the answer another form. */
  release: string;
  at: number;
  result: unknown;
}

/**
 * The browser database (IndexedDB through Dexie).
 * Each string lists the primary key first, then the indexes we query by.
 * Changing indexes means adding a new version(n) block; Dexie migrates for us.
 */
export const db = new Dexie('movetrace') as Dexie & {
  accounts: EntityTable<Account, 'id'>;
  games: EntityTable<Game, 'id'>;
  analyses: EntityTable<GameAnalysis, 'gameId'>;
  mistakes: EntityTable<StoredMistake, 'id'>;
  syncQueue: EntityTable<SyncItem, 'id'>;
  reviews: EntityTable<StoredReview, 'puzzleId'>;
  attempts: EntityTable<PuzzleAttempt, 'id'>;
  settings: EntityTable<Setting, 'key'>;
  gameKeys: EntityTable<GameKeys, 'gameId'>;
  gameReviews: EntityTable<SavedReview, 'gameId'>;
  positionEvals: EntityTable<PositionEval, 'key'>;
  serverAnalyses: Table<ServerAnalysis, [account: string, platformGameId: string]>;
  answers: EntityTable<SavedAnswer, 'key'>;
  brilliants: EntityTable<BrilliantMoves, 'gameId'>;
};

db.version(1).stores({
  accounts: 'id',
  games: 'id, account, playedAt, timeClass',
  analyses: 'gameId',
  mistakes: 'id, gameId, kind, positionKey, structureKey',
  syncQueue: '++id',
});

// Version 2 adds puzzle reviews and attempts. Dexie keeps the old tables as they are.
db.version(2).stores({
  reviews: 'puzzleId, dueAt',
  attempts: '++id, puzzleId, attemptedAt',
});

// Version 3 adds settings (the daily goal for gamification).
db.version(3).stores({ settings: 'key' });

// Version 4 caches each game's position keys, so deja vu and puzzles load fast.
db.version(4).stores({ gameKeys: 'gameId' });

// Version 5 keeps the game review's analysis, so a reviewed game opens at once.
db.version(5).stores({ gameReviews: 'gameId' });

// Version 6 recomputes each mistake's clock from its game's PGN with readClocks (D-072).
// The old reader gave a whole game no clocks when one comment was missing, and could put
// a reading on the wrong move when a comment was missing and another one extra. The
// clock report and the clock filters must read the same numbers.
db.version(6)
  .stores({})
  .upgrade(async (tx) => {
    const games = new Map<string, Game>();
    await tx.table<Game, string>('games').each((g) => void games.set(g.id, g));
    const clocksOf = new Map<string, (number | null)[] | null>();
    await tx
      .table<StoredMistake, string>('mistakes')
      .toCollection()
      .modify((m) => {
        const g = games.get(m.gameId);
        // A mistake restored from the server without its game keeps what it has.
        if (!g) return;
        if (!clocksOf.has(g.id)) {
          const r = readClocks(g.pgn);
          clocksOf.set(g.id, r.problem ? null : r.byPly);
        }
        m.clockSeconds = clocksOf.get(g.id)?.[m.ply] ?? null;
      });
  });

// Version 7 stamps each attempt with its puzzle's kind and length while the mistake still
// exists (D-074), so a later reanalysis that removes the mistake can't change old XP.
// Attempts whose mistake is already gone keep nothing and use the fallback.
db.version(7)
  .stores({})
  .upgrade(async (tx) => {
    const mistakes = new Map<string, StoredMistake>();
    await tx.table<StoredMistake, string>('mistakes').each((m) => void mistakes.set(m.id, m));
    await tx
      .table<PuzzleAttempt, number>('attempts')
      .toCollection()
      .modify((a) => {
        const m = mistakes.get(a.puzzleId);
        if (!m) return;
        a.kind ??= m.kind;
        a.length ??= maxPuzzleMoves(m);
      });
  });

/** Puts changed games back in the sync queue, inside an upgrade. */
async function queueGames(tx: Transaction, changed: Set<string>) {
  const games = new Set(await tx.table('games').toCollection().primaryKeys());
  const now = Date.now();
  await tx
    .table('syncQueue')
    .bulkAdd(
      [...changed]
        .filter((id) => games.has(id))
        .map((gameId) => ({ kind: 'game', payload: { gameId }, createdAt: now })),
    );
}

// Version 8 names more tactics in mistakes already analyzed (D-079): tactics that start on
// the line's second or third move, forks found in the line, and the tactic the better move
// had for every mistake (not only missed wins). Labels are only added, never taken away.
// Changed games go back in the sync queue, so the account's tactic counts match.
db.version(8)
  .stores({})
  .upgrade(async (tx) => {
    const changed = new Set<string>();
    await tx
      .table<StoredMistake, string>('mistakes')
      .toCollection()
      .modify((m) => {
        const motifs = retagMotifs({ ...m, motifs: m.motifs ?? [] });
        if (motifs.length === (m.motifs ?? []).length) return;
        m.motifs = motifs;
        changed.add(m.gameId);
      });
    await queueGames(tx, changed);
  });

// Version 9 can list the deep scans without reading the big review rows (D-374).
db.version(9).stores({ gameReviews: 'gameId, deep.depth' });

// Version 10 takes "hanging piece" off trades (D-500), a rook that took a rook and was taken
// back, and names the free pieces that were not taken (D-502). Changed games go back in the sync queue.
db.version(10)
  .stores({})
  .upgrade(async (tx) => {
    const pgns = new Map<string, string>();
    await tx.table<Game, string>('games').each((g) => void pgns.set(g.id, g.pgn));
    const changed = new Set<string>();
    await tx
      .table<StoredMistake, string>('mistakes')
      .toCollection()
      .modify((m) => {
        let motifs = m.motifs ?? [];
        try {
          motifs = renewMistakeMotifs({ ...m, motifs }, pgns.get(m.gameId));
        } catch {
          // A position chess.js refuses keeps its labels. An upgrade must never fail.
        }
        const old = new Set(m.motifs ?? []);
        if (motifs.length === old.size && motifs.every((x) => old.has(x))) return;
        m.motifs = motifs;
        changed.add(m.gameId);
      });
    await queueGames(tx, changed);
  });

// Version 11 keeps the engine's scores of single positions, for the moves you repeat (D-520).
db.version(11).stores({ positionEvals: 'key' });

// Version 12 says which analyses are new, and which have named tactics, without reading them:
// they are the biggest rows here (D-532).
db.version(12).stores({
  analyses: 'gameId, analyzedAt',
  gameKeys: 'gameId, [tactics.analyzedAt+tactics.rules]',
});

// Version 13 notes which engine results wait on the server for their game (D-612).
db.version(13).stores({ serverAnalyses: '[account+platformGameId]' });

// Version 14 keeps the last answers of the big sums, for the next visit (D-620).
db.version(14).stores({ answers: 'key' });

// Version 15 keeps the brilliant moves of each game, for the Games list (D-645). `*plies` lists
// the games that have one, without reading the others.
db.version(15).stores({ brilliants: 'gameId, analyzedAt, *plies' });

/**
 * When each game was analyzed, from the index alone. Whoever keeps what they worked out reads
 * only the analyses that are newer than that (D-532).
 */
export const analysisTimes = () => timesIn(db.analyses);

/** Which analysis the brilliant moves of each game were looked for in (D-645). */
export const brilliantTimes = () => timesIn(db.brilliants);

const timesIn = (table: Table): Promise<Map<string, number>> =>
  db.transaction('r', table, async () => {
    const [ids, times] = await Promise.all([
      table.orderBy('analyzedAt').primaryKeys(),
      table.orderBy('analyzedAt').keys(),
    ]);
    return new Map(ids.map((id, i) => [id as string, times[i] as number]));
  });

/** Rows in memory at the same time. An analysis is about 20 KB. */
const PART = 200;

interface RowsByGame {
  analyses: GameAnalysis;
  gameKeys: GameKeys;
}

/**
 * Reads these games' rows of a table. Asking for one after the other is slow for many rows, so
 * then it goes through the whole table, some rows at a time.
 */
export async function eachOf<T extends keyof RowsByGame>(
  name: T,
  gameIds: readonly string[],
  each: (row: RowsByGame[T]) => void,
) {
  const table = db.table<RowsByGame[T], string>(name);
  if (gameIds.length <= PART) {
    for (const row of await table.bulkGet([...gameIds])) if (row) each(row);
    return;
  }
  const wanted = new Set(gameIds);
  let last = '';
  let part: RowsByGame[T][];
  do {
    part = await table.where('gameId').above(last).limit(PART).toArray();
    for (const row of part) if (wanted.has(row.gameId)) each(row);
    last = part.at(-1)?.gameId ?? last;
  } while (part.length === PART);
}
