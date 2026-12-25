import { useEffect, useState, type ComponentType, type ReactNode } from 'react';

/**
 * A part of the app with a file of its own, like React's lazy(). The difference is what the
 * player sees: with the file there, the part is drawn at once. Once lazy() shows what it has
 * for the meantime, it keeps that up for 0.3 seconds, also when the file takes 10 ms (D-481).
 */
export function loadable<P extends object>(
  file: () => Promise<ComponentType<P>>,
  meanwhile: ReactNode,
) {
  /** The part, once its file is there. */
  let part: ComponentType<P> | null = null;
  const load = async () => (part ??= await file());

  function Loadable(props: P) {
    const [Part, setPart] = useState(() => part);
    useEffect(() => {
      if (Part) return;
      let gone = false;
      load().then(
        (loaded) => !gone && setPart(() => loaded),
        // Shown by the ErrorBoundary around it.
        (err: unknown) =>
          !gone &&
          setPart(() => {
            throw err;
          }),
      );
      return () => {
        gone = true;
      };
    }, [Part]);
    return Part ? <Part {...props} /> : meanwhile;
  }
  /** Gets the file before the part is needed. */
  Loadable.load = load;
  return Loadable;
}

/** The page that is open gets its own files first. */
const AHEAD_AFTER_MS = 1_000;

let ahead = false;
/** True while a file is loading that nobody waits for. */
export const loadingAhead = () => ahead;

/** When the browser has nothing else to do. Safari can't say when that is. */
const idle = () =>
  new Promise<void>((next) => {
    if ('requestIdleCallback' in window) requestIdleCallback(() => next(), { timeout: 5_000 });
    else setTimeout(next, 200);
  });

/** Loads these parts one after the other. A part that fails is asked for again when it is needed. */
export async function loadAhead(parts: { load: () => Promise<unknown> }[]) {
  await new Promise((next) => setTimeout(next, AHEAD_AFTER_MS));
  for (const { load } of parts) {
    await idle();
    ahead = true;
    await load().catch(() => undefined);
    ahead = false;
  }
}
