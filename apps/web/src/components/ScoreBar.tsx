/** Wins, draws and losses as one bar, like the explorer bars on Lichess. */
export function ScoreBar({ wins, draws, losses }: { wins: number; draws: number; losses: number }) {
  const n = wins + draws + losses || 1;
  const text = `${wins.toLocaleString()} won, ${draws.toLocaleString()} drawn, ${losses.toLocaleString()} lost`;
  return (
    <span className="score-bar" role="img" title={text} aria-label={text}>
      <span className="score-win" style={{ width: `${(wins / n) * 100}%` }} />
      <span className="score-draw" style={{ width: `${(draws / n) * 100}%` }} />
      <span className="score-loss" style={{ width: `${(losses / n) * 100}%` }} />
    </span>
  );
}
