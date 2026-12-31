import {
  DAILY_GOALS,
  DRILL_ROUNDS,
  GOOD_MOVES_SEARCHED,
  MAX_PRACTICE_DONE,
  MOTIFS,
  otherViewId,
} from '@movetrace/core';

/*
 * The strict check of a backup file (decision D-062). Every row of every table is checked
 * field by field, nested values too (engine evals, lines, positions), and the rows are
 * checked against each other: no duplicate keys, ids that match their parts, analyses
 * that belong to a game. Nothing is written until the whole file passes.
 *
 * Written by hand rather than with a schema library: the rules are few, and the web
 * bundle stays small. Each check returns null when the value is fine, or a short reason.
 */

/** The biggest file Import accepts. 2,000 analyzed games come to about 40 MB. */
export const MAX_BACKUP_BYTES = 200 * 1024 * 1024;

/** The most rows each table may have. Far above any real player, low enough to stop junk. */
export const MAX_ROWS = {
  accounts: 50,
  games: 100_000,
  analyses: 100_000,
  mistakes: 500_000,
  attempts: 1_000_000,
  reviews: 500_000,
  settings: 100,
} as const;

/** The most Stockfish engines the app will ever start at once, whatever a setting says. */
export const MAX_ENGINES = 16;
/** The most drilled positions a backup may bring. */
const MAX_DRILLS = 10_000;
/** A game longer than this many plies is not a real game. */
const MAX_PLIES = 1_200;

type Row = Record<string, unknown>;
type Check = (v: unknown) => string | null;

const isObj = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const string =
  (max = 200, min = 1): Check =>
  (v) =>
    typeof v !== 'string'
      ? 'should be text'
      : v.length < min
        ? 'is empty'
        : v.length > max
          ? `is longer than ${max} characters`
          : null;
const number =
  (min: number, max: number, integer = false): Check =>
  (v) =>
    !finite(v)
      ? 'should be a number'
      : v < min || v > max
        ? `should be between ${min} and ${max}`
        : integer && !Number.isInteger(v)
          ? 'should be a whole number'
          : null;
const bool: Check = (v) => (typeof v === 'boolean' ? null : 'should be true or false');
const oneOf =
  (values: readonly unknown[]): Check =>
  (v) =>
    values.includes(v) ? null : `should be one of ${values.join(', ')}`;
const nullable =
  (check: Check): Check =>
  (v) =>
    v === null ? null : check(v);
const optional =
  (check: Check): Check =>
  (v) =>
    v === undefined ? null : check(v);
/** Shown as a link, so a file from someone else must not bring one that runs code (D-452). */
const httpsLink: Check = (v) =>
  string(300)(v) ?? (/^https:\/\//i.test(v as string) ? null : 'is not a link to a website');
const uci: Check = (v) =>
  typeof v === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(v) ? null : 'is not a move';
const listOf =
  (check: Check, max: number): Check =>
  (v) => {
    if (!Array.isArray(v)) return 'should be a list';
    if (v.length > max) return `has more than ${max} items`;
    for (let i = 0; i < v.length; i++) {
      const why = check(v[i]);
      if (why) return `item ${i + 1} ${why}`;
    }
    return null;
  };
/** A FEN: six fields, the board has 8 ranks. Not a full legality check. */
const fen: Check = (v) => {
  if (typeof v !== 'string' || v.length > 100) return 'is not a position';
  const parts = v.split(' ');
  if (parts.length !== 6 || parts[0]!.split('/').length !== 8) return 'is not a position';
  return /^[wb]$/.test(parts[1]!) ? null : 'is not a position';
};
const MILLIS = number(0, 8_640_000_000_000, true);
const evalCheck: Check = (v) => {
  if (!isObj(v)) return 'should be an engine score';
  const hasCp = v.cp !== undefined;
  const hasMate = v.mate !== undefined && v.mate !== null;
  if (hasCp === hasMate) return 'should have exactly one of cp or mate';
  return hasCp ? number(-100_000, 100_000, true)(v.cp) : number(-500, 500, true)(v.mate);
};
const line = optional(listOf(uci, 40));

/** Field checks per table. Fields not listed are kept as they are. */
const FIELDS: Record<keyof typeof MAX_ROWS, Record<string, Check>> = {
  accounts: {
    id: string(80),
    platform: optional(oneOf(['chesscom'])),
    username: string(50),
    lastImportedAt: nullable(MILLIS),
    importedUntil: optional((v) => {
      if (!isObj(v)) return 'should be a list of dates per time control';
      for (const at of Object.values(v)) {
        const why = MILLIS(at);
        if (why) return why;
      }
      return null;
    }),
    sample: optional(oneOf([true, false])),
  },
  games: {
    id: string(110),
    platform: optional(oneOf(['chesscom'])),
    platformGameId: string(40),
    account: string(50),
    url: httpsLink,
    pgn: string(200_000),
    playedAt: MILLIS,
    timeClass: oneOf(['bullet', 'blitz', 'rapid', 'daily']),
    timeControl: string(40, 0),
    color: oneOf(['white', 'black']),
    result: oneOf(['win', 'draw', 'loss']),
    opponent: string(60, 0),
    playerRating: nullable(number(0, 4_000, true)),
    opponentRating: nullable(number(0, 4_000, true)),
    openingEco: nullable(string(10, 0)),
  },
  analyses: {
    gameId: string(110),
    depth: number(1, 60, true),
    positions: listOf((p) => {
      if (!isObj(p)) return 'should be an analyzed position';
      return evalCheck(p.eval) ?? (p.bestUci === null ? null : uci(p.bestUci)) ?? line(p.pv);
    }, MAX_PLIES + 1),
    analyzedAt: MILLIS,
    ms: optional(number(0, 86_400_000 * 7)),
    supersededAt: optional(MILLIS),
    history: optional(oneOf([true])),
  },
  mistakes: {
    id: string(120),
    gameId: string(110),
    account: optional(string(50)),
    ply: number(0, MAX_PLIES, true),
    fenBefore: fen,
    playedSan: string(12),
    playedUci: uci,
    bestUci: uci,
    kind: oneOf(['blunder', 'mistake', 'missed_win']),
    winBefore: number(0, 100),
    winAfter: number(0, 100),
    drop: number(-100, 100),
    phase: oneOf(['opening', 'middlegame', 'endgame']),
    clockSeconds: nullable(number(0, 1_000_000)),
    clockBefore: optional(nullable(number(0, 10_000_000))),
    drawnBy: optional(oneOf(['repetition', 'fifty_moves'])),
    positionKey: string(100),
    structureKey: string(100),
    motifs: listOf(oneOf(MOTIFS), MOTIFS.length),
    goodMoves: optional(number(1, GOOD_MOVES_SEARCHED, true)),
    bestLine: line,
    refutationLine: line,
  },
  attempts: {
    puzzleId: string(120),
    solved: bool,
    secondsTaken: number(0, 86_400 * 30),
    attemptedAt: MILLIS,
    moves: optional(number(0, 20, true)),
    kind: optional(oneOf(['blunder', 'mistake', 'missed_win'])),
    length: optional(number(1, 20, true)),
    usedHelp: optional(bool),
    puzzleRating: optional(number(0, 4_000)),
  },
  reviews: {
    puzzleId: string(120),
    dueAt: MILLIS,
    intervalDays: number(0, 100_000),
    ease: number(1, 5),
    successStreak: number(0, 10_000, true),
    retired: bool,
  },
  settings: { key: string(40) },
};

const RATING: Check = (v) => {
  if (!isObj(v)) return 'should be a rating';
  return (
    number(0, 4_000)(v.rating) ??
    number(30, 500)(v.rd) ??
    number(0.000_001, 1)(v.vol) ??
    number(0, 10_000_000, true)(v.games) ??
    optional(nullable(number(0, 4_000)))(v.seededFrom) ??
    optional((m) =>
      isObj(m) ? oneOf(['replayed', 'widened'])(m.method) : 'should be a rating migration',
    )(v.migration)
  );
};

/**
 * The settings a backup may bring, and their allowed values. Anything else is left out
 * and named on the confirmation screen; device-only settings are never imported.
 */
export const SETTING_VALUES: Record<string, Check> = {
  dailyGoal: oneOf(DAILY_GOALS),
  engineCores: number(1, MAX_ENGINES, true),
  puzzleRating: RATING,
  lichessPractice: (v) => {
    if (!isObj(v) || !isObj(v.done)) return 'should be the practice with Lichess puzzles';
    const all = Object.entries(v.done);
    if (all.length > MAX_PRACTICE_DONE) return `has more than ${MAX_PRACTICE_DONE} puzzles`;
    for (const [id, d] of all) {
      if (!/^\w{3,10}$/.test(id) || !isObj(d)) return 'has a damaged puzzle';
      const why = MILLIS(d.at) ?? bool(d.solved);
      if (why) return `has a puzzle that ${why}`;
    }
    return RATING(v.rating);
  },
  drills: (v) => {
    if (!isObj(v)) return 'should be a list of drills';
    const all = Object.entries(v);
    if (all.length > MAX_DRILLS) return `has more than ${MAX_DRILLS} drills`;
    for (const [key, d] of all) {
      if (!/^(white|black)\|.{10,100}$/.test(key) || !isObj(d)) return 'has a damaged drill';
      const why =
        number(0, DRILL_ROUNDS, true)(d.clean) ??
        number(0, 1_000_000, true)(d.rounds) ??
        optional(MILLIS)(d.firstAt) ??
        MILLIS(d.lastAt) ??
        nullable(MILLIS)(d.doneAt);
      if (why) return `has a drill that ${why}`;
    }
    return null;
  },
  winBacks: (v) => {
    if (!isObj(v)) return 'should be a list of games won back';
    const all = Object.entries(v);
    if (all.length > MAX_ROWS.games) return `has more than ${MAX_ROWS.games} games`;
    for (const [id, w] of all) {
      if (!GAME_ID.test(id) || !isObj(w)) return 'has a damaged game';
      const why = MILLIS(w.at) ?? bool(w.clean);
      if (why) return `has a game that ${why}`;
    }
    return null;
  },
};
export const LOCAL_ONLY_SETTINGS = new Set([
  'syncSignedIn',
  'lastSyncedAt',
  'syncCursor',
  'syncDevice',
  'syncUser',
  'syncOther',
  'lastBackup',
  'viewsSettled',
  'oldReviewsCounted',
  'accountsKnown',
  'analysesSent',
  'resultsSent',
  'repeatsShared',
  'latestImport',
  'skippedPuzzles',
  'moveTests',
  'savedPlan',
  'repeatedMistakes',
]);

const PUZZLE_ID = /^chesscom:[^:]+:\d+$/;
const GAME_ID = /^chesscom:[^:]+$/;

export interface CheckedBackup {
  tables: Record<keyof typeof MAX_ROWS, Row[]>;
  /** Attempts listed twice in the file (same puzzle, same moment): imported once. */
  duplicateAttempts: number;
  /** Setting names the file had that this app does not import. */
  ignoredSettings: string[];
}

/**
 * Checks every table of a parsed backup. Returns the rows to import, or throws an Error
 * whose message names the table, the row and the field.
 * `localGameIds` are the games already in this browser, for the reference checks.
 */
export function checkBackupTables(d: Row, localGameIds: ReadonlySet<string>): CheckedBackup {
  const tables = {} as CheckedBackup['tables'];
  for (const table of Object.keys(MAX_ROWS) as (keyof typeof MAX_ROWS)[]) {
    const rows = d[table] ?? [];
    if (!Array.isArray(rows)) throw new Error(`"${table}" should be a list.`);
    if (rows.length > MAX_ROWS[table])
      throw new Error(
        `"${table}" has ${rows.length} rows; at most ${MAX_ROWS[table]} are allowed.`,
      );
    rows.forEach((row: unknown, i) => {
      if (!isObj(row)) throw new Error(`Row ${i + 1} of "${table}" is damaged or incomplete.`);
      for (const [field, check] of Object.entries(FIELDS[table])) {
        const why = check(row[field]);
        if (why) throw new Error(`Row ${i + 1} of "${table}" is damaged: "${field}" ${why}.`);
      }
    });
    tables[table] = rows as Row[];
  }

  const unique = (table: keyof typeof MAX_ROWS, keyOf: (r: Row) => string) => {
    const seen = new Set<string>();
    tables[table].forEach((r, i) => {
      const k = keyOf(r);
      if (seen.has(k))
        throw new Error(`Row ${i + 1} of "${table}" repeats "${k}", which is already in the file.`);
      seen.add(k);
    });
    return seen;
  };
  unique('accounts', (r) => r.id as string);
  const gameIds = unique('games', (r) => r.id as string);
  unique('analyses', (r) => r.gameId as string);
  unique('mistakes', (r) => r.id as string);
  unique('reviews', (r) => r.puzzleId as string);
  unique('settings', (r) => r.key as string);

  // Ids must agree with their parts, so a row can't pose as another game's.
  const at = (table: string, i: number, why: string) =>
    new Error(`Row ${i + 1} of "${table}" ${why}.`);
  tables.accounts.forEach((r, i) => {
    if (r.id !== `chesscom:${r.username as string}`) throw at('accounts', i, 'has the wrong id');
  });
  tables.games.forEach((r, i) => {
    // The second view of a game has the account in its id (D-272).
    const plain = `chesscom:${r.platformGameId as string}`;
    if (r.id !== plain && r.id !== otherViewId(plain, r.account as string))
      throw at('games', i, 'has the wrong id');
  });
  tables.mistakes.forEach((r, i) => {
    if (!GAME_ID.test(r.gameId as string) || r.id !== `${r.gameId as string}:${r.ply as number}`)
      throw at('mistakes', i, 'has an id that does not match its game and move');
  });
  for (const table of ['attempts', 'reviews'] as const)
    tables[table].forEach((r, i) => {
      if (!PUZZLE_ID.test(r.puzzleId as string)) throw at(table, i, 'names an unknown puzzle');
    });
  // An analysis needs its game. Mistakes may come without one: a browser that restored
  // puzzles from the server has mistakes whose games were never imported.
  tables.analyses.forEach((r, i) => {
    const id = r.gameId as string;
    if (!gameIds.has(id) && !localGameIds.has(id))
      throw at('analyses', i, `belongs to game "${id}", which is not in the file or here`);
  });

  // The same attempt twice (same puzzle, same moment) is imported once.
  const seenAttempts = new Set<string>();
  const attempts = tables.attempts.filter((a) => {
    const k = `${a.puzzleId as string}@${a.attemptedAt as number}`;
    if (seenAttempts.has(k)) return false;
    seenAttempts.add(k);
    return true;
  });
  const duplicateAttempts = tables.attempts.length - attempts.length;
  tables.attempts = attempts;

  const ignoredSettings: string[] = [];
  tables.settings = tables.settings.filter((s, i) => {
    const key = s.key as string;
    if (LOCAL_ONLY_SETTINGS.has(key)) return false;
    const check = SETTING_VALUES[key];
    if (!check) {
      ignoredSettings.push(key);
      return false;
    }
    const why = check(s.value);
    if (why) throw at('settings', i, `has a bad "${key}": it ${why}`);
    return true;
  });

  return { tables, duplicateAttempts, ignoredSettings };
}
