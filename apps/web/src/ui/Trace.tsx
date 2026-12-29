/**
 * The dotted trace of the logo as a counter: one dot per puzzle of today's goal, gold once
 * it is solved. The text beside it says the same.
 */
export function Trace({ done, total }: { done: number; total: number }) {
  return (
    <span className="trace" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={i < done ? 'done' : ''} />
      ))}
    </span>
  );
}
