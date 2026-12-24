import { fillKeyCache, type DejaVuData } from './dejavu';
import { dataGeneration } from './generation';
import { heavy } from './heavy';
import { scopeAccount } from './scope';

/** The page's own copy, kept until the games, the mistakes or the chosen account change. */
let kept: { stamp: number; account: string; data: Promise<DejaVuData> } | null = null;

/**
 * Deja vu for its page. The worker for the big sums works it out (D-477): the page stays
 * usable meanwhile, and after the home page's advice the worker has it ready.
 */
export async function dejaVuForPage(
  onProgress: (done: number, total: number) => void,
  stillWanted: () => boolean,
): Promise<DejaVuData> {
  // New games are read first and from here, so the page can say how far it is.
  await fillKeyCache(onProgress, stillWanted);
  const stamp = dataGeneration();
  const account = scopeAccount();
  if (kept?.stamp !== stamp || kept.account !== account) {
    const mine = { stamp, account, data: heavy.dejaVu() };
    kept = mine;
    // A failed run must not stay for good.
    mine.data.catch(() => {
      if (kept === mine) kept = null;
    });
  }
  return kept.data;
}
