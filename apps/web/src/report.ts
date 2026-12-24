import { useEffect, useState } from 'react';
import { reportError } from './errors';
import { useDataGeneration } from './generation';

/**
 * Loads a report and loads it again when games or mistakes change. Not a
 * live query, because these save what they worked out (position keys, tactics).
 */
export function useReport<T>(load: () => Promise<T>, where: string): T | undefined {
  const [data, setData] = useState<T | undefined>(undefined);
  const generation = useDataGeneration();
  const loaded = data !== undefined;
  useEffect(() => {
    let cancelled = false;
    // After the first load, wait a moment: an analysis changes mistakes game after game.
    const timer = setTimeout(
      () =>
        load().then(
          (d) => !cancelled && setData(d),
          (err: unknown) => reportError(err, where),
        ),
      loaded ? 1_000 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // `loaded` is left out on purpose: the first result must not trigger a second load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generation, load, where]);
  return data;
}
