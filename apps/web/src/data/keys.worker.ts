/// <reference lib="webworker" />
import { replayKeys } from './keys';

/**
 * Replays PGNs off the main thread and sends back each game's position keys.
 * Replaying 2,000 games takes about 10 seconds; doing that on the page froze it.
 * Anything that is not a list of games gets an empty answer rather than a crash.
 */
self.onmessage = (e: MessageEvent<unknown>) => {
  const games = Array.isArray(e.data)
    ? (e.data as unknown[]).filter(
        (g): g is { id: string; pgn: string } =>
          typeof g === 'object' &&
          g !== null &&
          typeof (g as { id?: unknown }).id === 'string' &&
          typeof (g as { pgn?: unknown }).pgn === 'string',
      )
    : [];
  self.postMessage(replayKeys(games));
};
