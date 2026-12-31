/*
 * The player goes first (D-633, learn note 131). Work nobody waits for, like the analysis of
 * many games, runs in as many engines as the device has room for. On a phone that left so
 * little for the rest that checking one puzzle move took ten seconds, and scrolling stuttered.
 * So those engines stop while the player waits for an answer or touches the page.
 */

/** The page counts as in use for this long after a touch: a swipe rolls on, a tap draws. */
const CALM_MS = 800;
/** How often a resting engine looks if it can go on. */
const LOOK_MS = 100;

/** Searches the player waits for, right now. */
let asked = 0;
let touchedAt = -Infinity;
const working = new Set<() => void>();

const interrupt = () => working.forEach((stop) => stop());

/** The player waits for an engine from now on, until the returned function is called. */
export function playerAsks(): () => void {
  asked++;
  interrupt();
  return () => void asked--;
}

/** The player touched the page. */
export function playerTouched() {
  touchedAt = performance.now();
  interrupt();
}

const busy = () => asked > 0 || performance.now() - touchedAt < CALM_MS;

/** Resolves once nobody waits and the page is left alone. */
export async function playerDone(): Promise<void> {
  while (busy()) await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
}

/** Calls `stop` when the player needs the device. Returns how to end that. */
export function whenPlayerNeeds(stop: () => void): () => void {
  working.add(stop);
  return () => void working.delete(stop);
}

/** Starts to watch for touches, clicks, keys and scrolling. */
export function watchPlayer() {
  for (const sign of ['pointerdown', 'touchmove', 'wheel', 'keydown', 'scroll'])
    window.addEventListener(sign, playerTouched, { passive: true, capture: true });
}
