import '../puzzles/puzzle-parts.css';

const ICONS = {
  first: 'M5 5h2.5v14H5zM19 5v14L8.5 12z',
  back: 'M17 5v14L6.5 12z',
  next: 'M7 5v14l10.5-7z',
  last: 'M16.5 5H19v14h-2.5zM5 5v14l10.5-7z',
};

/**
 * Step through moves, the same four buttons on every page with a board. `at` runs from -1, the
 * position before the first move, to `last`.
 */
export function StepButtons({
  at,
  last,
  go,
  first = 'First position',
}: {
  at: number;
  last: number;
  go: (at: number) => void;
  /** What the first button is called where it isn't the start of a game. */
  first?: string;
}) {
  const button = (icon: keyof typeof ICONS, label: string, to: number, disabled: boolean) => (
    <button
      type="button"
      className="secondary"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={() => go(to)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={ICONS[icon]} />
      </svg>
    </button>
  );
  return (
    <div className="step-buttons" role="group" aria-label="Step through the moves">
      {button('first', first, -1, at <= -1)}
      {button('back', 'Previous move', at - 1, at <= -1)}
      {button('next', 'Next move', at + 1, at >= last)}
      {button('last', 'Last move', last, at >= last)}
    </div>
  );
}
