import { positionKey } from '@movetrace/core';
import { BUY_ME_A_COFFEE_URL } from './links';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function App() {
  const isolated = typeof window !== 'undefined' && window.crossOriginIsolated;

  return (
    <div className="page">
      <header className="header">
        <span className="logo">Movetrace</span>
      </header>

      <main className="main">
        <h1>Learn from the mistakes you keep making.</h1>
        <p>
          Import your Chess.com games, analyze them on your own device, and train on the positions
          you get wrong again and again.
        </p>
        <p className="muted">Coming soon. This is the Phase A shell.</p>

        <dl className="status">
          <dt>Shared core package</dt>
          <dd>
            <code>{positionKey(START_FEN)}</code>
          </dd>
          <dt>Cross-origin isolated (needed for fast Stockfish)</dt>
          <dd>{isolated ? 'yes' : 'no'}</dd>
        </dl>
      </main>

      <footer className="footer">
        <span>Movetrace is open source under GPL-3.</span>
        <a href={BUY_ME_A_COFFEE_URL} target="_blank" rel="noreferrer">
          Buy me a coffee
        </a>
      </footer>
    </div>
  );
}
