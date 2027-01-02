import {
  byWork,
  filterGames,
  findSpots,
  findStructures,
  isEarlyTrifle,
  mergeLines,
  sameKind,
  SPOT_DEFAULTS,
  spotAt,
  spotNews,
  spotPhase,
  type DejaVuFilter,
  type DejaVuGame,
  type Line,
  type Mistake,
  type MistakeGroup,
  type Phase,
  type Spot,
  type SpotNews,
  type StructureSpot,
} from '@movetrace/core';
import { loadDejaVu, type DejaVuData } from './dejavu';
import { latestImport } from '../games/latest-import';
import { loadMoveTests } from './move-tests';

/*
 * What the Deja vu page shows for its filters. This runs in the worker for the big sums
 * (D-530): with thousands of games it takes a second for every filter, and the games alone
 * are 40 MB. They stay in the worker, and the page gets the lists.
 */

/**
 * The spots that came up in two games or more. The home page asks twice (advice and week) and
 * the Deja vu page too, so the answer is kept for as long as deja vu keeps the same games and
 * the engine has answered nothing new about nearby positions (D-241). New answers are saved
 * last.
 */
const spotCache = new WeakMap<DejaVuGame[], { newest: string | undefined; spots: Spot[] }>();
export async function allSpots(games: DejaVuGame[]): Promise<Spot[]> {
  const tests = await loadMoveTests();
  const newest = [...tests.keys()].at(-1);
  const kept = spotCache.get(games);
  if (kept && kept.newest === newest) return kept.spots;
  const spots = findSpots(games, { ...SPOT_DEFAULTS, minGames: 2 }, tests);
  spotCache.set(games, { newest, spots });
  return spots;
}

/** Those worth the player's time: without the small slips of the first 5 moves (D-657). */
export const repeatedSpots = async (games: DejaVuGame[]): Promise<Spot[]> =>
  (await allSpots(games)).filter((s) => !s.slips || !isEarlyTrifle(s));

export interface PhaseLines {
  positions: Line<Spot>[];
  /** The tactics that go wrong again and again later in the game (D-659). */
  kinds: MistakeGroup[];
  structures: Line<StructureSpot>[];
}

/**
 * The lists for some of the games: one entry per line, the worst first (D-131, D-658), for the
 * whole game and for each phase (D-160).
 */
export async function dejaVuLines(
  data: Pick<DejaVuData, 'games' | 'mistakes'>,
  filter: DejaVuFilter,
  minGames = SPOT_DEFAULTS.minGames,
) {
  const everything = Object.values(filter).every((wanted) => wanted === undefined);
  const games = everything ? data.games : filterGames(data.games, filter);
  // A mistake made twice is listed too, unless only common positions are asked for (D-522).
  const twice = minGames <= SPOT_DEFAULTS.minGames;
  const spots = (await repeatedSpots(games))
    .filter((s) => s.games >= minGames || (twice && s.slips > 1))
    .sort(byWork);
  const analyzed = games.filter((g) => g.analyzed);
  const kinds = (of: readonly Mistake[]) => sameKind(of, analyzed);
  const byPhase = (phase?: Phase): PhaseLines => ({
    positions: mergeLines(phase ? spots.filter((s) => spotPhase(s) === phase) : spots),
    kinds: kinds(phase ? data.mistakes.filter((m) => m.phase === phase) : data.mistakes),
    structures: mergeLines(findStructures(games, { ...SPOT_DEFAULTS, minGames }, phase)),
  });
  return {
    games: games.length,
    analyzed: analyzed.length,
    all: byPhase(),
    opening: byPhase('opening'),
    middlegame: byPhase('middlegame'),
    endgame: byPhase('endgame'),
  };
}

export interface ImportNews {
  /** When the import finished. */
  at: number;
  /** Games it added, and how many of them are analyzed so far. */
  games: number;
  analyzed: number;
  news: SpotNews[];
}

/**
 * What the latest import says about old mistakes (D-133). Null when there was no import
 * since this was added, or when it brought every game there is: then nothing came before it.
 */
export async function loadImportNews({
  games,
}: Pick<DejaVuData, 'games'>): Promise<ImportNews | null> {
  const latest = await latestImport();
  if (!latest) return null;
  const ids = new Set(latest.ids);
  const added = games.filter((g) => ids.has(g.id));
  if (!added.length || added.length === games.length) return null;
  return {
    at: latest.at,
    games: added.length,
    analyzed: added.filter((g) => g.analyzed).length,
    news: spotNews(await repeatedSpots(games), ids),
  };
}

/** What the page asks for: its filters, and the position a link to a drill names. */
export interface DejaVuAsk {
  filter: DejaVuFilter;
  minGames: number;
  drill?: string;
}

/** Everything the page shows. */
export interface DejaVuLists
  extends
    Awaited<ReturnType<typeof dejaVuLines>>,
    Pick<DejaVuData, 'mistakeKeys' | 'skippedGames'> {
  /** The opening of each game, also of those the filters leave out. */
  openingOf: Map<string, string | null>;
  /** What the link names. A habit from the Openings page is in no list here (D-523). */
  linked: Spot | null;
  news: ImportNews | null;
}

export async function loadDejaVuLists({
  filter,
  minGames,
  drill,
}: DejaVuAsk): Promise<DejaVuLists> {
  const data = await loadDejaVu();
  const lines = await dejaVuLines(data, filter, minGames);
  // A link from the Openings page can name a small slip of the first moves, which is not listed.
  const spots = drill ? await allSpots(data.games) : [];
  return {
    ...lines,
    mistakeKeys: data.mistakeKeys,
    skippedGames: data.skippedGames,
    openingOf: new Map(data.games.map((g) => [g.id, g.opening ?? null])),
    linked: drill ? spotAt(data.games, spots, drill) : null,
    news: await loadImportNews(data),
  };
}
