import { useState } from 'react';
import { BUY_ME_A_COFFEE_URL } from './links';
import { AccountPage } from './pages/AccountPage';
import { DejaVuPage } from './pages/DejaVuPage';
import { GamesPage } from './pages/GamesPage';
import { ImportPage } from './pages/ImportPage';
import { MistakesPage } from './pages/MistakesPage';
import { PuzzlesPage } from './pages/PuzzlesPage';

const PAGES = {
  import: { label: 'Import', Component: ImportPage },
  games: { label: 'Games', Component: GamesPage },
  mistakes: { label: 'Mistakes', Component: MistakesPage },
  puzzles: { label: 'Puzzles', Component: PuzzlesPage },
  dejavu: { label: 'Deja vu', Component: DejaVuPage },
  account: { label: 'Account', Component: AccountPage },
} as const;

type PageId = keyof typeof PAGES;

export function App() {
  const [page, setPage] = useState<PageId>('import');
  const { Component } = PAGES[page];

  return (
    <div className="page">
      <header className="header">
        <span className="logo">Movetrace</span>
        <nav className="nav">
          {(Object.keys(PAGES) as PageId[]).map((id) => (
            <button
              key={id}
              type="button"
              className={id === page ? 'nav-link active' : 'nav-link'}
              onClick={() => setPage(id)}
            >
              {PAGES[id].label}
            </button>
          ))}
        </nav>
      </header>

      <main className="main">
        <Component />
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
