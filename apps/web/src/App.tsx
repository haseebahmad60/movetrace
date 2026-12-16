import { useState } from 'react';
import { BUY_ME_A_COFFEE_URL } from './links';
import { AccountPage } from './pages/AccountPage';
import { DejaVuPage } from './pages/DejaVuPage';
import { GamesPage } from './pages/GamesPage';
import { ImportPage } from './pages/ImportPage';
import { MistakesPage } from './pages/MistakesPage';
import { ProgressChip } from './components/ProgressChip';
import { ProgressPage } from './pages/ProgressPage';
import { PuzzlesPage } from './pages/PuzzlesPage';
import type { PuzzleFocus } from './puzzles';

const PAGES = {
  import: { label: 'Import', Component: ImportPage },
  games: { label: 'Games', Component: GamesPage },
  mistakes: { label: 'Mistakes', Component: MistakesPage },
  puzzles: { label: 'Puzzles', Component: PuzzlesPage },
  dejavu: { label: 'Deja vu', Component: DejaVuPage },
  progress: { label: 'Progress', Component: ProgressPage },
  account: { label: 'Account', Component: AccountPage },
} as const;

type PageId = keyof typeof PAGES;

export function App() {
  const [page, setPage] = useState<PageId>('import');
  /** Set by "Practice" on the Deja vu page: the Puzzles page then shows one pattern only. */
  const [focus, setFocus] = useState<PuzzleFocus | null>(null);
  const { Component } = PAGES[page];

  function open(id: PageId) {
    setFocus(null);
    setPage(id);
  }

  return (
    <div className="page">
      <header className="header">
        <span className="logo">Movetrace</span>
        <ProgressChip onOpen={() => open('progress')} />
        <nav className="nav">
          {(Object.keys(PAGES) as PageId[]).map((id) => (
            <button
              key={id}
              type="button"
              className={id === page ? 'nav-link active' : 'nav-link'}
              onClick={() => open(id)}
            >
              {PAGES[id].label}
            </button>
          ))}
        </nav>
      </header>

      <main className="main">
        {page === 'puzzles' ? (
          <PuzzlesPage focus={focus} onClearFocus={() => setFocus(null)} />
        ) : page === 'dejavu' ? (
          <DejaVuPage
            onPractice={(f) => {
              setFocus(f);
              setPage('puzzles');
            }}
          />
        ) : (
          <Component />
        )}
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
