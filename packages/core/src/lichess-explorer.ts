import type { Color } from './eval';
import type { TimeClass } from './game';

/*
 * Reading Lichess's opening explorer (decision D-101): the address to ask, and the answer
 * turned into the player's point of view. The requests themselves are in the web app.
 * API reference: https://lichess.org/api#tag/Opening-Explorer
 */

export const EXPLORER_ORIGIN = 'https://explorer.lichess.org';

export type ExplorerDb = 'lichess' | 'masters';

/** Lichess's rating groups. Each runs up to the next one; 2500 has no end. */
export const RATING_GROUPS = [0, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500] as const;
export type RatingGroup = (typeof RATING_GROUPS)[number];

/**
 * The two rating groups closest to a Chess.com rating. Lichess ratings run higher (a
 * Chess.com 1200 is often a Lichess 1400 to 1600), so the group above is included. An
 * estimate: there is no official conversion.
 */
export function ratingGroupsNear(rating: number | null): RatingGroup[] {
  const r = rating ?? 1500;
  let i = 0;
  while (i < RATING_GROUPS.length - 1 && RATING_GROUPS[i + 1]! <= r) i++;
  return RATING_GROUPS.slice(i, i + 2);
}

/** Lichess's speeds for a Chess.com time class. Everything but very fast games by default. */
export function speedsFor(timeClass: TimeClass | null): string[] {
  switch (timeClass) {
    case 'bullet':
      return ['bullet'];
    case 'blitz':
      return ['blitz'];
    case 'rapid':
      return ['rapid', 'classical'];
    case 'daily':
      return ['correspondence'];
    default:
      return ['blitz', 'rapid', 'classical'];
  }
}

export interface ExplorerQuery {
  db: ExplorerDb;
  /** Moves from the start position, in UCI. */
  play: string[];
  ratings?: readonly RatingGroup[];
  speeds?: readonly string[];
}

/** The same question always gives the same address, so answers can be cached by it. */
export function explorerUrl(q: ExplorerQuery): string {
  const params: [string, string][] = [['play', q.play.join(',')]];
  if (q.db === 'lichess')
    params.push(
      ['variant', 'standard'],
      ['speeds', (q.speeds ?? speedsFor(null)).join(',')],
      ['ratings', (q.ratings ?? ratingGroupsNear(null)).join(',')],
      ['recentGames', '0'],
    );
  params.push(['topGames', '4']);
  // Every value is letters, digits and commas, which are safe in an address as they are.
  return `${EXPLORER_ORIGIN}/${q.db}?${params.map(([k, v]) => `${k}=${v}`).join('&')}`;
}

interface Counts {
  white: number;
  draws: number;
  black: number;
}

export interface ReferenceMove extends Counts {
  san: string;
  uci: string;
  games: number;
  /** Percent of the games in this position that chose it. */
  sharePct: number;
  averageRating: number | null;
}

export interface ReferenceGame {
  url: string;
  white: string;
  black: string;
  winner: Color | null;
  year: number | null;
}

export interface ReferencePosition extends Counts {
  games: number;
  opening: string | null;
  moves: ReferenceMove[];
  topGames: ReferenceGame[];
}

/** (wins + draws / 2) / games for `color`, in percent. */
export function scoreFor(c: Counts, color: Color): number {
  const games = c.white + c.draws + c.black;
  return games ? Math.round(((c[color] + c.draws / 2) / games) * 100) : 0;
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
const count = (x: unknown) => (typeof x === 'number' && x > 0 ? x : 0);
const counts = (o: Record<string, unknown>): Counts => ({
  white: count(o.white),
  draws: count(o.draws),
  black: count(o.black),
});
const total = (c: Counts) => c.white + c.draws + c.black;

function readPlayer(x: unknown): string {
  if (!isObject(x) || typeof x.name !== 'string') return '?';
  return typeof x.rating === 'number' ? `${x.name} (${x.rating})` : x.name;
}

/** Checks and simplifies an answer. Throws when it isn't an explorer answer at all. */
export function parseReference(json: unknown): ReferencePosition {
  if (!isObject(json) || !Array.isArray(json.moves))
    throw new Error('Lichess sent an answer Movetrace could not read.');
  const all = counts(json);
  const games = total(all);
  const moves = (json.moves as unknown[]).flatMap((m): ReferenceMove[] => {
    if (!isObject(m) || typeof m.san !== 'string' || typeof m.uci !== 'string') return [];
    const c = counts(m);
    return [
      {
        san: m.san,
        uci: m.uci,
        ...c,
        games: total(c),
        sharePct: games ? Math.round((total(c) / games) * 1000) / 10 : 0,
        averageRating: typeof m.averageRating === 'number' ? m.averageRating : null,
      },
    ];
  });
  const top = Array.isArray(json.topGames) ? (json.topGames as unknown[]) : [];
  return {
    ...all,
    games,
    opening:
      isObject(json.opening) && typeof json.opening.name === 'string' ? json.opening.name : null,
    moves,
    topGames: top.flatMap((g): ReferenceGame[] => {
      if (!isObject(g) || typeof g.id !== 'string' || !/^\w+$/.test(g.id)) return [];
      return [
        {
          url: `https://lichess.org/${g.id}`,
          white: readPlayer(g.white),
          black: readPlayer(g.black),
          winner: g.winner === 'white' || g.winner === 'black' ? g.winner : null,
          year: typeof g.year === 'number' ? g.year : null,
        },
      ];
    }),
  };
}

/** "1,234,567" is hard to compare at a glance: 1.2M, 34k, 812. */
export function shortCount(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e4) return `${Math.round(n / 1e3)}k`;
  return String(n);
}
