import { useEffect } from 'react';
import { reportError } from '../errors';

/** Phones and tablets. A computer goes on working when its screen turns off. */
export const isTouch = () =>
  typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

/**
 * Keeps a phone's screen on while something runs that a locked phone would stop (D-610). The
 * browser takes the lock back whenever the page is hidden, so it is asked for again.
 */
export function useScreenOn(busy: boolean) {
  useEffect(() => {
    if (!busy || !isTouch() || !('wakeLock' in navigator)) return;
    let over = false;
    let lock: WakeLockSentinel | null = null;
    const ask = async () => {
      if (document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        const got = await navigator.wakeLock.request('screen');
        if (over) await got.release();
        else lock = got;
      } catch (err) {
        // "Not now": the battery is low, or the page was just hidden.
        if (!(err instanceof DOMException && err.name === 'NotAllowedError'))
          reportError(err, 'Keeping the screen on');
      }
    };
    const onLook = () => void ask();
    onLook();
    document.addEventListener('visibilitychange', onLook);
    return () => {
      over = true;
      document.removeEventListener('visibilitychange', onLook);
      void lock?.release();
    };
  }, [busy]);
}
