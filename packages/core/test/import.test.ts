import { describe, expect, it } from 'vitest';
import fixture from './fixtures/chesscom-month.json';
import { importChessCom } from '../src/import';
import { PoliteFetcher } from '../src/rate-limit';

const base = 'https://api.chess.com/pub/player/haseebatchess/games';

function fakeFetcher(): PoliteFetcher {
  const routes: Record<string, unknown> = {
    [`${base}/archives`]: { archives: [`${base}/2026/10`, `${base}/2026/11`] },
    [`${base}/2026/10`]: { games: [] },
    [`${base}/2026/11`]: fixture,
  };
  return new PoliteFetcher({
    minGapMs: 0,
    fetchFn: async (url) => {
      const body = routes[url];
      return { ok: !!body, status: body ? 200 : 404, json: async () => body };
    },
  });
}

async function collect(gen: AsyncGenerator<unknown[]>) {
  const all = [];
  for await (const batch of gen) all.push(...batch);
  return all;
}

describe('importChessCom', () => {
  it('imports every game for the player', async () => {
    const games = await collect(
      importChessCom({ username: 'haseebatchess', fetcher: fakeFetcher() }),
    );
    expect(games).toHaveLength(4);
  });

  it('filters by time class', async () => {
    const games = await collect(
      importChessCom({ username: 'haseebatchess', fetcher: fakeFetcher(), timeClasses: ['rapid'] }),
    );
    expect(games).toHaveLength(1);
  });

  it('skips games already stored', async () => {
    const first = await collect(
      importChessCom({ username: 'haseebatchess', fetcher: fakeFetcher() }),
    );
    const known = new Set((first as { id: string }[]).map((g) => g.id));
    const again = await collect(
      importChessCom({ username: 'haseebatchess', fetcher: fakeFetcher(), knownIds: known }),
    );
    expect(again).toHaveLength(0);
  });

  it('reports progress per month', async () => {
    const seen: string[] = [];
    await collect(
      importChessCom({
        username: 'haseebatchess',
        fetcher: fakeFetcher(),
        onProgress: (d, t) => seen.push(`${d}/${t}`),
      }),
    );
    expect(seen).toEqual(['1/2', '2/2']);
  });
});
