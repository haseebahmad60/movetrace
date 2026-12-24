import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { watchDatabase } from './dbstatus';
import { importOnOpen } from './import-on-open';
import { initAutoSync } from './sync';
import { finishLichessLogin } from './lichess';
import { countOldReviews } from './old-reviews';
import { keepForOffline } from './offline';
import { loadPagesAhead } from './page-files';
import { initTheme } from './theme';
import { watchForUpdates } from './update';
import { rememberVisits } from './visits';
import '@fontsource-variable/archivo/wdth.css';
import './styles.css';
import { reportError, watchErrors } from './errors';

const root = document.getElementById('root');
if (!root) throw new Error('No #root element in index.html');

initTheme();
watchErrors();
watchForUpdates();
watchDatabase();
keepForOffline();
// Coming back from the Lichess login (D-101). Fixes the address before the first render.
void finishLichessLogin();
// Before the router listens, so a page finds its visit when it is drawn.
rememberVisits();
// Games from older versions are put in order once (D-272), before the first sync sends them.
import('./game-views')
  .then((m) => m.settleOldGames())
  .catch((err: unknown) => reportError(err, 'Settling old games'))
  // So do games reviewed before a review counted as an analysis (D-430).
  .then(countOldReviews)
  .catch((err: unknown) => reportError(err, 'Counting old reviews'))
  .finally(() => void initAutoSync())
  // The player's own choice on Settings; most of the time it does nothing.
  .then(() => importOnOpen())
  .catch((err: unknown) => reportError(err, 'Import when the app opens'));
// A puzzle rating from before D-058 moves to the current scale once (D-075).
// Loaded on its own, so the puzzle code stays out of the main bundle (D-068).
import('./puzzles')
  .then((m) => m.migratePuzzleRating())
  .catch((err: unknown) => reportError(err, 'Rating migration'));

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
void loadPagesAhead();
