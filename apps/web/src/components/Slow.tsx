import { useEffect, useState } from 'react';
import { reportError } from '../errors';

/** Loading this long is a problem worth knowing about, for us and for the player. */
const SLOW_MS = 10_000;

/**
 * "Loading...", and after 10 seconds a way out (D-324). A request or a database that never
 * answers gives no error, so without this the page would say "Loading..." forever.
 */
export function Loading({ what, className = 'muted' }: { what: string; className?: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSlow(true);
      reportError(new Error(`${what} needed over 10 seconds to load`), 'Slow page load');
    }, SLOW_MS);
    return () => clearTimeout(timer);
  }, [what]);
  if (!slow) return <p className={className}>Loading...</p>;
  return (
    <div className={className} role="status" data-testid="slow-load">
      <p>
        This takes longer than usual. Reloading the page often helps. Your games and progress are
        safe.
      </p>
      <button type="button" onClick={() => window.location.reload()}>
        Reload the page
      </button>
    </div>
  );
}
