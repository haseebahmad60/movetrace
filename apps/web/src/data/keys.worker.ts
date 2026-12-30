/// <reference lib="webworker" />
import { replayKeys } from './keys';

/**
 * Replays PGNs off the main thread and sends back each game's position keys.
 * With thousands of games even the quick reader needs seconds on a phone, and the page must not
 * freeze meanwhile (D-061, D-632).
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
