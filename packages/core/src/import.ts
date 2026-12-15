import { archivesInRange, archivesUrl, fromChessCom, type ChessComGame } from './chesscom';
import type { Game, TimeClass } from './game';
import { PoliteFetcher } from './rate-limit';

export interface ImportOptions {
  username: string;
  from?: Date;
  to?: Date;
  /** Only keep these time classes. Empty or missing means all. */
  timeClasses?: TimeClass[];
  /** Game ids already stored, so we don't hand them back again. */
  knownIds?: Set<string>;
  fetcher?: PoliteFetcher;
  onProgress?: (done: number, total: number) => void;
}

/**
 * Downloads a player's Chess.com games, newest month first.
 * Yields one batch of games per month, so the UI can save and show progress as it goes.
 */
export async function* importChessCom(opts: ImportOptions): AsyncGenerator<Game[]> {
  const fetcher = opts.fetcher ?? new PoliteFetcher();
  const { archives } = await fetcher.getJson<{ archives: string[] }>(archivesUrl(opts.username));
  const months = archivesInRange(archives, opts.from, opts.to).reverse();
  const classes = opts.timeClasses?.length ? new Set(opts.timeClasses) : null;
  const fromMs = opts.from?.getTime() ?? -Infinity;
  const toMs = opts.to?.getTime() ?? Infinity;

  for (const [i, url] of months.entries()) {
    const { games } = await fetcher.getJson<{ games: ChessComGame[] }>(url);
    const batch: Game[] = [];
    for (const raw of games) {
      const g = fromChessCom(raw, opts.username);
      if (!g) continue;
      if (classes && !classes.has(g.timeClass)) continue;
      if (g.playedAt < fromMs || g.playedAt > toMs) continue;
      if (opts.knownIds?.has(g.id)) continue;
      batch.push(g);
    }
    opts.onProgress?.(i + 1, months.length);
    if (batch.length) yield batch;
  }
}
