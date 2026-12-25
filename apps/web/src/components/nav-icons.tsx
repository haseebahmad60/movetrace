/** The five icons of the bar at the bottom of a phone. Drawn for a 24 × 24 field. */
const SHAPES: Record<string, React.ReactNode> = {
  Home: <path d="M4 11.2 12 4.5l8 6.7M6.2 9.6V19.5h11.6V9.6" />,
  Games: (
    <>
      <path d="M4.5 4.5h15v15h-15z" />
      <path d="M4.5 4.5H12V12H4.5zM12 12h7.5v7.5H12z" fill="currentColor" />
    </>
  ),
  Training: (
    <>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3.2" fill="currentColor" />
    </>
  ),
  Stats: <path d="M4 19.5h16M7 16v-4.5M12 16V5M17 16V8.5" />,
  Settings: (
    <>
      <path d="M4 8h8.5M17.5 8H20M4 16h2.5M11.5 16H20" />
      <circle cx="15" cy="8" r="2.5" />
      <circle cx="9" cy="16" r="2.5" />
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
