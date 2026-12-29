import type { ReactNode } from 'react';

/** "‹ 3 of 251 ›": on to the one before or after, without going back to the list. */
export function Switcher({
  what,
  at,
  of,
  onPick,
  children,
  testId,
}: {
  /** What the buttons go to: "mistake", "position". */
  what: string;
  /** Which one is open, from 0. */
  at: number;
  of: number;
  onPick: (at: number) => void;
  children: ReactNode;
  testId?: string;
}) {
  const button = (to: number, label: string, sign: string) => (
    <button
      type="button"
      className="secondary"
      aria-label={label}
      title={label}
      disabled={to < 0 || to >= of}
      onClick={() => onPick(to)}
    >
      {sign}
    </button>
  );
  return (
    <div className="switcher" data-testid={testId}>
      {button(at - 1, `Previous ${what}`, '‹')}
      <span className="small" aria-live="polite">
        {children}
      </span>
      {button(at + 1, `Next ${what}`, '›')}
    </div>
  );
}
