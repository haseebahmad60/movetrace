/** The five icons of the bar at the bottom of a phone. Drawn for a 24 × 24 field. */
const SHAPES: Record<string, React.ReactNode> = {
  Home: <path d="M4 11.2 12 4.5l8 6.7M6.2 9.6V19.5h11.6V9.6" />,
  Games: (
    <>
      <path d="M4.5 4.5h15v15h-15z" />
      <path d="M4.5 4.5H12V12H4.5zM12 12h7.5v7.5H12z" fill="currentColor" />
    </>
  ),
  Puzzles: (
    <>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3.2" fill="currentColor" />
    </>
  ),
  // Two boards, one behind the other: the same position again.
  'Deja vu': (
    <>
      <path d="M8.5 8.5h11v11h-11z" />
      <path d="M15.5 8.5v-4h-11v11h4" />
      <circle cx="14" cy="14" r="2.2" fill="currentColor" />
    </>
  ),
  More: (
    <>
      <circle cx="5.5" cy="12" r="1.3" fill="currentColor" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" />
      <circle cx="18.5" cy="12" r="1.3" fill="currentColor" />
    </>
  ),
};

export function NavIcon({ name }: { name: string }) {
  return (
    <svg
      className="nav-icon"
      viewBox="0 0 24 24"
      width={24}
      height={24}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {SHAPES[name]}
    </svg>
  );
}
