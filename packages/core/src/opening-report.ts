import type { Color } from './eval';
import type { TimeClass } from './game';
import { reliabilityOf, type Reliability } from './insights';
import type { Motif } from './motifs';
import type { GameStat } from './trends';
import { firstErrors, performanceRating, type FirstErrors } from './opening-insights';

/*
 * The opening report (decision D-043). Groups games by opening family and color, the way
 * Chess.com names the opening in each game's PGN (see opening.ts). Games without a name
 * fall back to a clearly labeled ECO group. Nothing is guessed.
 */

export interface OpeningRow {
  opening: string;
  color: Color;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  /** (wins + draws / 2) / games, percent. */
  scorePct: number;
  /** How many of the games are analyzed; accuracy and errors are over those only. */
  analyzed: number;
  accuracy: number | null;
  blundersPerGame: number | null;
  errorsPerGame: number | null;
  /** The most common tactics in this opening's mistakes. */
  topMotifs: { motif: Motif; count: number }[];
  reliability: Reliability;
  /** The rating your results in this opening were worth (D-056). */
  performance: number | null;
  /** When your first error comes in these games (D-056). */
  firstErrors: FirstErrors;
}

export interface OpeningOptions {
  color?: Color;
  timeClass?: TimeClass;
  /** Openings with fewer games are left out. */
  minGames?: number;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

export function openingReport(games: GameStat[], opts: OpeningOptions = {}): OpeningRow[] {
  const groups = new Map<string, GameStat[]>();
  for (const g of games) {
    if (!g.opening) continue;
    if (opts.color && g.color !== opts.color) continue;
    if (opts.timeClass && g.timeClass !== opts.timeClass) continue;
    const key = `${g.color}|${g.opening}`;
    groups.set(key, [...(groups.get(key) ?? []), g]);
  }
  const rows: OpeningRow[] = [];
  for (const list of groups.values()) {
    if (list.length < (opts.minGames ?? 1)) continue;
    const wins = list.filter((g) => g.result === 'win').length;
    const draws = list.filter((g) => g.result === 'draw').length;
    const analyzed = list.filter((g) => g.accuracy !== null);
    const motifCount = new Map<Motif, number>();
    for (const g of analyzed)
      for (const m of g.motifs) motifCount.set(m, (motifCount.get(m) ?? 0) + 1);
    const avg = (f: (g: GameStat) => number) =>
      analyzed.length ? round1(analyzed.reduce((s, g) => s + f(g), 0) / analyzed.length) : null;
    rows.push({
      opening: list[0]!.opening!,
      color: list[0]!.color,
      games: list.length,
      wins,
      draws,
      losses: list.length - wins - draws,
      scorePct: Math.round(((wins + draws / 2) / list.length) * 100),
      analyzed: analyzed.length,
      accuracy: avg((g) => g.accuracy!),
      blundersPerGame: avg((g) => g.blunders),
      errorsPerGame: avg((g) => g.errors),
      topMotifs: [...motifCount]
        .map(([motif, count]) => ({ motif, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 3),
      reliability: reliabilityOf(list.length),
      performance: performanceRating(list),
      firstErrors: firstErrors(list),
    });
  }
  return rows.sort((a, b) => b.games - a.games || a.opening.localeCompare(b.opening));
}
