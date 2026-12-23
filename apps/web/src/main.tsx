import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { watchDatabase } from './dbstatus';
import { initAutoSync } from './sync';
import { finishLichessLogin } from './lichess';
import { initTheme } from './theme';
import { watchForUpdates } from './update';
import '@fontsource-variable/archivo/wdth.css';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('No #root element in index.html');

initTheme();
watchForUpdates();
watchDatabase();
void initAutoSync();
// Coming back from the Lichess login (D-101). Fixes the address before the first render.
void finishLichessLogin();
// A puzzle rating from before D-058 moves to the current scale once (D-075).
// Loaded on its own, so the puzzle code stays out of the main bundle (D-068).
import('./puzzles')
  .then((m) => m.migratePuzzleRating())
  .catch((err: unknown) => console.error('Rating migration failed', err));

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
