import type { ComponentType } from 'react';
import { loadAhead, loadable } from './ui/loadable';
import { Loading } from './ui/Slow';

/*
 * Every page but the home page has a file of its own, so the first screen doesn't wait for the
 * board, the review and the reports (D-068). The files come ahead of time, so opening a page
 * doesn't wait for them either (D-481).
 */

const page = <P extends object>(file: () => Promise<ComponentType<P>>) =>
  loadable(file, <Loading what="A page" />);

export const PuzzlesPage = page(() => import('./puzzles/PuzzlesPage').then((m) => m.PuzzlesPage));
export const PracticePage = page(() =>
  import('./puzzles/PracticePage').then((m) => m.PracticePage),
);
export const GamesPage = page(() => import('./games/GamesPage').then((m) => m.GamesPage));
export const ReviewPage = page(() => import('./review/ReviewPage').then((m) => m.ReviewPage));
export const AnalysisPage = page(() => import('./review/AnalysisPage').then((m) => m.AnalysisPage));
export const ImportPage = page(() => import('./games/ImportPage').then((m) => m.ImportPage));
export const MistakesPage = page(() =>
  import('./mistakes/MistakesPage').then((m) => m.MistakesPage),
);
export const DejaVuPage = page(() => import('./dejavu/DejaVuPage').then((m) => m.DejaVuPage));
export const OpeningsPage = page(() =>
  import('./openings/OpeningsPage').then((m) => m.OpeningsPage),
);
export const ProgressPage = page(() =>
  import('./progress/ProgressPage').then((m) => m.ProgressPage),
);
export const ClockPage = page(() => import('./progress/ClockPage').then((m) => m.ClockPage));
export const SettingsPage = page(() =>
  import('./settings/SettingsPage').then((m) => m.SettingsPage),
);
export const OpenGamePage = page(() => import('./games/OpenGamePage').then((m) => m.OpenGamePage));
export const WinPage = page(() => import('./win/WinPage').then((m) => m.WinPage));

/** Loads every page while the player looks at the first one. The likely next ones come first. */
export const loadPagesAhead = () =>
  loadAhead([
    PuzzlesPage,
    WinPage,
    GamesPage,
    ReviewPage,
    DejaVuPage,
    MistakesPage,
    ProgressPage,
    OpeningsPage,
    AnalysisPage,
    PracticePage,
    ImportPage,
    ClockPage,
    SettingsPage,
    OpenGamePage,
  ]);
