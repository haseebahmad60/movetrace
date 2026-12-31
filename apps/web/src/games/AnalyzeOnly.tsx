import type { Game } from '@movetrace/core';
import { pref, setPref, usePref, type PrefValue } from '../settings/prefs';
import { TIME_CLASSES } from './importer';

type Kind = PrefValue<'analyzeOnly'>;

/** The games an analysis takes: all that wait, or only those of the chosen time control (D-641). */
export const ofKind = <G extends Pick<Game, 'timeClass'>>(
  games: G[],
  kind = pref('analyzeOnly'),
) => (kind === 'all' ? games : games.filter((g) => g.timeClass === kind));

/** "3 rapid games", or "3 games" when every kind counts. */
export const gamesOfKind = (n: number, kind: Kind) =>
  `${n.toLocaleString()} ${kind === 'all' ? '' : `${kind} `}${n === 1 ? 'game' : 'games'}`;

/**
 * Which games to analyze. Stands wherever an analysis starts, and every such place follows it,
 * also the analysis that starts by itself. With one kind of game there is nothing to choose.
 */
export function AnalyzeOnly({ waiting }: { waiting: readonly Game[] }) {
  const kind = usePref('analyzeOnly');
  const count = (tc: string) => waiting.filter((g) => g.timeClass === tc).length;
  const kinds = TIME_CLASSES.filter((tc) => count(tc) || tc === kind);
  if (!waiting.length || kinds.length < 2) return null;
  return (
    <select
      aria-label="Which games to analyze"
      value={kind}
      onChange={(e) => setPref('analyzeOnly', e.target.value as Kind)}
    >
      <option value="all">All time controls</option>
      {kinds.map((tc) => (
        <option key={tc} value={tc}>
          Only {tc} ({count(tc).toLocaleString()})
        </option>
      ))}
    </select>
  );
}
