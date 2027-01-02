import {
  asksForRepeated,
  countWaiting,
  distinctPuzzles,
  gamesSince,
  groupedByGame,
  isEmptyFilter,
  markDejaVu,
  matchesFilter,
  mixReviewsAndNew,
  newestFirst,
  openingFamily,
  puzzleFromMistake,
  puzzleStage,
  puzzleThemes,
  sessionFilter,
  sessionLength,
  SESSIONS,
  startRating,
  type FilterContext,
  type Game,
  type MistakeFilter,
  type Puzzle,
  type PuzzleTheme,
  type Rating,
  type SessionId,
} from '@movetrace/core';
import { db, type StoredMistake } from '../data/db';
import { mistakeKey } from '../dejavu/dejavu';
import { findRepeated } from '../dejavu/repeated';
import { newestGames, scopedGameIdsNewestFirst, scopedGames, scopedMistakes } from '../data/scope';
import { REST_MS, skippedPuzzles } from './skips';

/*
 * Which puzzles to do now, and how many there are of each kind. Nothing here needs the
 * engine, so the counts can run in the worker, away from the page (heavy-jobs.ts, D-470).
 */

export type PuzzleOrder = 'newest' | 'grouped';

/**
 * Which puzzles may come (D-652): `new` only ones never tried, `mixed` also reviews that are
 * due in every third place, `repeats` only those reviews.
 */
export type PuzzleShow = 'new' | 'mixed' | 'repeats';

/**
 * A puzzle in the queue. Building one reads its position with chess.js, which takes some
 * milliseconds, so a queue of 300 is built one by one, as the puzzles come up (D-470).
 */
export interface QueuedPuzzle extends Pick<Puzzle, 'id' | 'gameId' | 'ply' | 'weight' | 'dejaVu'> {
  /** The player has tried it before. */
  tried: boolean;
  /** The puzzle itself: always the same object. */
  build: () => Puzzle;
}

/** What to keep away for now: skipped puzzles, and positions practiced within the last day. */
async function restingPuzzles(mistakes: StoredMistake[], now: number) {
  const [skipped, attempts] = await Promise.all([
    skippedPuzzles(now),
    db.attempts
      .where('attemptedAt')
      .above(now - REST_MS)
      .toArray(),
  ]);
  const ids = new Set(attempts.map((a) => a.puzzleId));
  const practiced = new Set(mistakes.filter((m) => ids.has(m.id)).map((m) => m.positionKey));
  return { skipped, practiced };
}

/** What a filter can ask about the games. Reading them all is slow, so only when it does. */
const asksAboutGames = (f: MistakeFilter) => !!(f.opening || f.recent || f.timeClass || f.pattern);

/** Facts the puzzle filters need, loaded once per queue. */
async function puzzleContext(filters: MistakeFilter[], repeated: ReadonlySet<string>, now: number) {
  const withGames = filters.some(asksAboutGames);
  const [mistakes, gameIds, reviews, games, analyzed] = await Promise.all([
    scopedMistakes(),
    scopedGameIdsNewestFirst(),
    db.reviews.toArray(),
    withGames ? scopedGames() : ([] as Game[]),
    withGames ? db.analyses.toCollection().primaryKeys() : [],
  ]);
  const colorOf = new Map(games.map((g) => [g.id, g.color]));
  const timeClassOf = new Map(games.map((g) => [g.id, g.timeClass]));
  // "Your last N games" means your last N analyzed games: the others have no mistakes yet.
  const done = new Set<string>(analyzed);
  const byDate = games.filter((g) => done.has(g.id)).sort((a, b) => b.playedAt - a.playedAt);
  // The opening filter needs each game's opening, read from its PGN; done only when asked.
  let openingOf: Map<string, string | null> | null = null;
  const ctx = (filter: MistakeFilter): FilterContext => {
    if (filter.opening && !openingOf)
      openingOf = new Map(games.map((g) => [g.id, openingFamily(g.pgn)]));
    return {
      openingOf: (id) => openingOf?.get(id) ?? null,
      patternKeyOf: (m, kind) => mistakeKey(m, kind, colorOf),
      recentGameIds: new Set(byDate.slice(0, filter.recent ?? 0).map((g) => g.id)),
      isDejaVu: (m) => repeated.has(`${m.gameId}:${m.ply}`),
      timeClassOf: (id) => timeClassOf.get(id) ?? null,
    };
  };
  return {
    mistakes,
    since: gamesSince(gameIds),
    ...(await restingPuzzles(mistakes, now)),
    reviews: new Map(reviews.map((r) => [r.puzzleId, r])),
    ctx,
  };
}

type PuzzleContext = Awaited<ReturnType<typeof puzzleContext>>;

/**
 * The mistakes a filter picks, one per position. An empty filter means the daily queue:
 * due or new. With a filter, what was practiced within the last day is left out, unless
 * nothing else is left (D-220).
 */
function choose(c: PuzzleContext, filter: MistakeFilter, now: number): StoredMistake[] {
  if (isEmptyFilter(filter))
    return distinctPuzzles(c.mistakes, c.reviews, c.since).filter((m) =>
      ['due', 'new'].includes(puzzleStage(c.reviews.get(m.id), now)),
    );
  const ctx = c.ctx(filter);
  const all = c.mistakes.filter((m) => matchesFilter(m, filter, ctx));
  const clear = distinctPuzzles(all, c.reviews, c.since, asksForRepeated(filter));
  // Asked for just these (one game, one position), better a vague puzzle than none (D-550).
  const matching = clear.length ? clear : distinctPuzzles(all, c.reviews, c.since, true);
  const open = matching.filter((m) => !c.reviews.get(m.id)?.retired);
  const rested = open.filter((m) => !c.practiced.has(m.positionKey));
  return rested.length ? rested : open.length ? open : matching;
}

/**
 * For an empty daily queue: how many puzzles there are at all, how many repeats are due, and
 * when the next one comes back. Null when every puzzle is retired.
 */
export async function nextReview(
  now = Date.now(),
): Promise<{ puzzles: number; due: number; dueAt: number | null }> {
  const [mistakes, saved] = await Promise.all([scopedMistakes(), db.reviews.toArray()]);
  const reviews = new Map(saved.map((r) => [r.puzzleId, r]));
  const puzzles = distinctPuzzles(mistakes, reviews);
  const open = puzzles.flatMap((m) => {
    const r = reviews.get(m.id);
    return r && !r.retired ? [r.dueAt] : [];
  });
  return {
    puzzles: puzzles.length,
    due: open.filter((at) => at <= now).length,
    dueAt: open.length ? Math.min(...open) : null,
  };
}

/** The most puzzles loaded at once. Nobody solves 300 in a sitting. */
export const SESSION_SIZE = 300;

export interface QueueOptions {
  /** At most this many puzzles (a training session). */
  limit?: number;
  /** Most damaging first instead of the usual order (the blunder recovery session). */
  worstFirst?: boolean;
  /** New ones, repeats, or both. */
  show?: PuzzleShow;
  /** The id of a puzzle to put in front, if it is waiting. */
  first?: string | null;
  /** The puzzles from repeated positions and structures (repeated.ts). */
  repeated?: ReadonlySet<string>;
  now?: number;
}

/**
 * Puzzles to do now: new ones, from the newest games first (D-653). `mixed` puts a review that
 * is due in every third place (D-220). Mistakes from repeated positions or structures are
 * marked, and come before others of their game (D-028).
 * With a filter (a weak spot, a tactic, a deja vu pattern, one game), only those puzzles. Once
 * all of them were tried they can be practiced any time; those not due yet come last, the
 * soonest due first. Retired ones join only if nothing else matches (decision D-041).
 * A puzzle skipped within the last day goes to the very end.
 */
export async function loadPuzzleQueue(
  order: PuzzleOrder,
  filter: MistakeFilter = {},
  opts: QueueOptions = {},
): Promise<QueuedPuzzle[]> {
  const { now = Date.now(), show = 'mixed', repeated = new Set<string>() } = opts;
  const c = await puzzleContext([filter], repeated, now);
  const all = markDejaVu(
    choose(c, filter, now).map((m) => ({
      id: m.id,
      gameId: m.gameId,
      ply: m.ply,
      weight: m.drop,
      dejaVu: false,
      m,
    })),
    (id) => repeated.has(id),
  );
  type Waiting = (typeof all)[number];
  const limit = opts.limit ?? SESSION_SIZE;
  const stage = (x: Waiting) => puzzleStage(c.reviews.get(x.id), now);
  const isNew = (x: Waiting) => stage(x) === 'new';
  const wanted = () => {
    if (show === 'repeats') return all.filter((x) => stage(x) === 'due');
    // Who picked a theme or a game still gets its puzzles when none of them is new.
    if (show === 'new' && (isEmptyFilter(filter) || all.some(isNew))) return all.filter(isNew);
    return all;
  };
  const skipped = wanted().filter((x) => c.skipped.has(x.id));
  const open = wanted().filter((x) => !c.skipped.has(x.id));
  const reviews = open.filter((x) => stage(x) === 'due');
  const fresh = open.filter(isNew);
  // Tried before and not due yet, or retired: only extra practice, so they come last.
  const extra = open.filter((x) => ['early', 'retired'].includes(stage(x)));

  const pick = (): Waiting[] => {
    if (opts.worstFirst) {
      const byWeight = (list: Waiting[]) => list.sort((a, b) => b.weight - a.weight);
      return [...byWeight([...reviews, ...fresh]), ...byWeight(extra), ...byWeight(skipped)];
    }
    // A big backlog is cut to one session's worth: the most overdue reviews, and the new
    // puzzles from the newest games. The rest wait for next time.
    const dueAt = (x: Waiting) => c.reviews.get(x.id)!.dueAt;
    const overdue = reviews.sort((a, b) => dueAt(a) - dueAt(b)).slice(0, limit);
    const arrange = (list: Waiting[]) =>
      order === 'newest' ? newestFirst(list, c.since, limit) : groupedByGame(list, c.since);
    // Grouped order keeps each game's puzzles together, so it can't mix the two lists.
    const main = (
      order === 'newest'
        ? mixReviewsAndNew(overdue, arrange(fresh))
        : [...arrange(overdue), ...arrange(fresh)]
    ).slice(0, limit);
    // Extra practice takes the ones next in line for a review, so it isn't the same few again.
    const soonest = extra.sort((a, b) => dueAt(a) - dueAt(b)).slice(0, limit - main.length);
    const picked = [...main, ...arrange(soonest), ...arrange(skipped)];
    const front = open.find((x) => x.id === opts.first);
    return front ? [front, ...picked.filter((x) => x !== front)] : picked;
  };

  const picked = pick().slice(0, limit);
  const [games, usual] = await Promise.all([
    db.games.bulkGet([...new Set(picked.map((x) => x.gameId))]),
    startFromGames(),
  ]);
  const ratingOf = new Map(games.map((g) => [g?.id, g?.playerRating ?? null]));
  return picked.map(({ m, ...x }) => {
    const tried = c.reviews.has(x.id);
    let built: Puzzle | undefined;
    const build = () =>
      (built ??= {
        ...puzzleFromMistake(m, ratingOf.get(x.gameId) ?? null, usual.rating),
        weight: x.weight,
        dejaVu: x.dejaVu,
        tried,
      });
    return { ...x, tried, build };
  });
}

/**
 * How many puzzles each training session has right now. `focus` is the filter of the
 * training priority (priority.ts), or null when there is none to make puzzles from.
 */
export async function sessionChoices(focus: MistakeFilter | null = null, now = Date.now()) {
  const filters = SESSIONS.map((s) => sessionFilter(s.id, focus));
  const c = await puzzleContext(
    filters.flatMap((f) => f ?? []),
    new Set(await findRepeated()),
    now,
  );
  const counts: Partial<Record<SessionId, number>> = {};
  SESSIONS.forEach((s, i) => {
    const filter = filters[i];
    counts[s.id] = filter ? Math.min(choose(c, filter, now).length, sessionLength(s.id)) : 0;
  });
  const daily = countWaiting(
    distinctPuzzles(c.mistakes, c.reviews, c.since).map((m) => m.id),
    c.reviews,
    now,
  );
  counts.daily = daily.fresh;
  counts.repeats = Math.min(daily.due, sessionLength('repeats'));
  return { counts, daily };
}

/** Themes already worked out, by everything they depend on that can change. */
const themesOf = new Map<string, PuzzleTheme[]>();
/** If this runs on the page after all, the page gets a turn after this long (D-193). */
const COUNT_SLICE_MS = 30;

/** How many open (not retired) puzzles each theme has, for the theme picker (D-055). */
export async function themeCounts(): Promise<Map<PuzzleTheme, number>> {
  const [all, saved] = await Promise.all([scopedMistakes(), db.reviews.toArray()]);
  const reviews = new Map(saved.map((r) => [r.puzzleId, r]));
  const mistakes = distinctPuzzles(all, reviews);
  const counts = new Map<PuzzleTheme, number>();
  let sliceStart = performance.now();
  for (const m of mistakes) {
    if (reviews.get(m.id)?.retired) continue;
    const key = [m.fenBefore, m.bestUci, m.winBefore, m.motifs, m.bestLine, m.goodMoves].join('|');
    let themes = themesOf.get(key);
    if (!themes) {
      themes = puzzleThemes(m);
      themesOf.set(key, themes);
      if (performance.now() - sliceStart > COUNT_SLICE_MS) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        sliceStart = performance.now();
      }
    }
    for (const t of themes) counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return counts;
}

/** How many recent games the starting rating looks at. */
const START_GAMES = 50;

/** The player's usual rating, for puzzles from games without one (D-058). */
export async function startFromGames(): Promise<Rating> {
  const recent = await newestGames(START_GAMES);
  return startRating(recent.map((g) => g.playerRating));
}
