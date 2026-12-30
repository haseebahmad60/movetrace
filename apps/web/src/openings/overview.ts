import {
  buildExplorer,
  openingLines,
  openingMistakes,
  repertoire,
  type Color,
  type OpeningGame,
  type OpeningLine,
  type RepertoireRow,
  type Spot,
  type SpotVisit,
  type TimeClass,
} from '@movetrace/core';
import { fillKeyCache, loadDejaVu } from '../dejavu/dejavu';
import { loadMoveTests } from '../dejavu/move-tests';
import { loadOpeningGames } from './openings';

/*
 * The Openings overview: lines that go badly or well, and the repertoire (D-100). It is worked
 * out in the worker (D-621). The page used to get every game for it, 17 MB with 5,000 games,
 * and stood still for most of a second on a phone.
 */

/** Lines listed of each kind. */
const LINES = 3;
/** Rows of a repertoire table: a first move seen once or twice says little. */
const REPERTOIRE_ROWS = 4;
/** Repeated mistakes for each color. The page shows this many in all, Deja vu has the rest. */
const MISTAKES = 6;

/** What one color's games say. */
export interface OpeningSide {
  weak: OpeningLine[];
  strong: OpeningLine[];
  repertoire: RepertoireRow[];
}

/** For all games, and for each time control alone, so the page's filter needs no new sum. */
type ByTimeClass<T> = Partial<Record<TimeClass | 'all', T>>;

function byTimeClass<G extends { timeClass?: TimeClass }, T>(
  games: readonly G[],
  of: (games: readonly G[]) => T,
): ByTimeClass<T> {
  const found: ByTimeClass<T> = { all: of(games) };
  for (const tc of new Set(games.flatMap((g) => g.timeClass ?? [])))
    found[tc] = of(games.filter((g) => g.timeClass === tc));
  return found;
}

export interface OpeningOverview {
  games: number;
  sides: ByTimeClass<Record<Color, OpeningSide>>;
}

export async function loadOpeningOverview(): Promise<OpeningOverview> {
  // Games that were just imported have no positions yet.
  await fillKeyCache();
  const games = await loadOpeningGames();
  const side = (of: readonly OpeningGame[], color: Color): OpeningSide => {
    const index = buildExplorer(of, color);
    return {
      weak: openingLines(index, color, 'weak', LINES),
      strong: openingLines(index, color, 'strong', LINES),
      repertoire: repertoire(index, color)
        .slice(0, REPERTOIRE_ROWS)
        .map((r) => ({ ...r, moves: r.moves.slice(0, REPERTOIRE_ROWS) })),
    };
  };
  return {
    games: games.length,
    sides: byTimeClass(games, (of) => ({ white: side(of, 'white'), black: side(of, 'black') })),
  };
}

export interface OpeningMistake {
  spot: Spot;
  /** The game that went wrong last in the position the entry is named after. */
  last: SpotVisit;
  /** The moves that led there in that game. */
  line: string[];
}

/** The opening mistakes (D-523). Which games count decides what repeats. */
export async function loadOpeningMistakes(): Promise<ByTimeClass<OpeningMistake[]>> {
  const [{ games }, tests] = await Promise.all([loadDejaVu(), loadMoveTests()]);
  return byTimeClass(games, (of) => {
    const sansOf = new Map(of.map((g) => [g.id, g.sans ?? []]));
    const all = openingMistakes(of, tests);
    // Enough for each color, because the page can be about one of them.
    const worst = new Set(
      (['white', 'black'] as const).flatMap((color) =>
        all.filter((s) => s.color === color).slice(0, MISTAKES),
      ),
    );
    return all
      .filter((s) => worst.has(s))
      .map((spot) => {
        const last = spot.visits.findLast((v) => v.slip && v.key === spot.key)!;
        return { spot, last, line: sansOf.get(last.gameId)!.slice(0, last.ply) };
      });
  });
}
