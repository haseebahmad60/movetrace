/// <reference lib="webworker" />
import { pliesFromPgn, positionKey } from '@movetrace/core';

/**
 * Replays PGNs off the main thread and sends back each game's position keys.
 * Replaying 2,000 games takes about 10 seconds; doing that on the page froze it.
 */
self.onmessage = (e: MessageEvent<{ id: string; pgn: string }[]>) => {
  const out = e.data.map(({ id, pgn }) => {
    try {
      return { gameId: id, keys: pliesFromPgn(pgn).map((p) => positionKey(p.fenBefore)) };
    } catch {
      return { gameId: id, keys: [] };
    }
  });
  self.postMessage(out);
};
