import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { watchDatabase } from './data/dbstatus';
import { watchOpening } from './games/import-on-open';
import { initAutoSync } from './account/sync';
import { resumeAnalysis } from './engine/run';
import { watchPlayer } from './engine/player-first';
import { finishLichessLogin } from './openings/lichess';
import { keepForOffline } from './offline';
import { watchInstall } from './install/install';
import { watchForNewVersion } from './install/new-version';
import { loadPagesAhead } from './page-files';
import { takeShared } from './games/shared';
import { initTheme } from './settings/theme';
import { watchForUpdates } from './update';
import { rememberVisits } from './ui/visits';
import '@fontsource-variable/archivo/wdth.css';
import './styles.css';
import { reportError, watchErrors } from './errors';

const root = document.getElementById('root');
if (!root) throw new Error('No #root element in index.html');

initTheme();
// Opened from a phone's share list (D-613). First, so nothing else sees the shared text.
takeShared();
watchErrors();
watchForUpdates();
watchForNewVersion();
watchInstall();
watchDatabase();
watchPlayer();
keepForOffline();
// Coming back from the Lichess login (D-101). Fixes the address before the first render.
void finishLichessLogin();
// Before the router listens, so a page finds its visit when it is drawn.
rememberVisits();
// Games from older versions are put in order once (D-272), before the first sync sends them.
import('./games/game-views')
  .then((m) => m.settleOldGames())
  .catch((err: unknown) => reportError(err, 'Settling old games'))
  .finally(() => {
    void initAutoSync();
    resumeAnalysis().catch((err: unknown) => reportError(err, 'Resuming the analysis'));
    // The player's own choice; until they make it, this does nothing.
    watchOpening();
  });
// A puzzle rating from before D-058 moves to the current scale once (D-075).
// Loaded on its own, so the puzzle code stays out of the main bundle (D-068).
import('./puzzles/puzzles')
  .then((m) => m.migratePuzzleRating())
  .catch((err: unknown) => reportError(err, 'Rating migration'));

// Once the page is there: which old mistakes make clear puzzles (D-550).
window.setTimeout(() => {
  import('./engine/puzzle-check')
    .then((m) => m.checkOldPuzzles())
    .catch((err: unknown) => reportError(err, 'Check of old puzzles'));
}, 5_000);

// Puzzles from Lichess for when there is no internet (D-656). What fails waits for the next start.
window.setTimeout(() => {
  import('./puzzles/practice').then((m) => m.keepPracticeFiles()).catch(() => undefined);
}, 15_000);

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
void loadPagesAhead();
