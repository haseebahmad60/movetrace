import { fillKeyCache } from './dejavu';
import type { DejaVuAsk, DejaVuLists } from './dejavu-lists';
import { dataGeneration } from '../data/generation';
import { heavy } from '../data/heavy';
import { loadMoveTests } from './move-tests';
import { scopeAccount } from '../data/scope';

/** The last lists, kept until the question, the data or the engine's answers change. */
let kept: { key: string; lists: Promise<DejaVuLists> } | null = null;

/**
 * The lists for the Deja vu page. The worker for the big sums works them out (D-477, D-530):
 * the page stays usable meanwhile, and after the home page's advice the worker has the games
 * ready.
 */
export async function dejaVuForPage(
  ask: DejaVuAsk,
  onProgress: (done: number, total: number) => void,
  stillWanted: () => boolean,
): Promise<DejaVuLists> {
  // New games are read first and from here, so the page can say how far it is.
  await fillKeyCache(onProgress, stillWanted);
  // The newest answer about a nearby position (D-241). Every answer can change the lists.
  const newest = [...(await loadMoveTests()).keys()].at(-1);
  const key = JSON.stringify([dataGeneration(), scopeAccount(), ask, newest]);
  if (kept?.key !== key) {
    const mine = { key, lists: heavy.dejaVu(ask) };
    kept = mine;
    // A failed run must not stay for good.
    mine.lists.catch(() => {
      if (kept === mine) kept = null;
    });
  }
  return kept.lists;
}
