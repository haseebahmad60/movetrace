import type { ComponentType } from 'react';
import { loadAhead, loadable } from './components/loadable';
import { Loading } from './components/Slow';

/*
 * Every page but the home page has a file of its own, so the first screen doesn't wait for the
 * board, the review and the reports (D-068). The files come ahead of time, so opening a page
 * doesn't wait for them either (D-481).
 */

const page = <P extends object>(file: () => Promise<ComponentType<P>>) =>
  loadable(file, <Loading what="A page" />);

export const PuzzlesPage = page(() => import('./pages/PuzzlesPage').then((m) => m.PuzzlesPage));
export const PracticePage = page(() => import('./pages/PracticePage').then((m) => m.PracticePage));
export const GamesPage = page(() => import('./pages/GamesPage').then((m) => m.GamesPage));
export const ReviewPage = page(() => import('./pages/ReviewPage').then((m) => m.ReviewPage));
export const AnalysisPage = page(() => import('./pages/AnalysisPage').then((m) => m.AnalysisPage));
export const ImportPage = page(() => import('./pages/ImportPage').then((m) => m.ImportPage));
export const MistakesPage = page(() => import('./pages/MistakesPage').then((m) => m.MistakesPage));
export const DejaVuPage = page(() => import('./pages/DejaVuPage').then((m) => m.DejaVuPage));
export const OpeningsPage = page(() => import('./pages/OpeningsPage').then((m) => m.OpeningsPage));
export const ProgressPage = page(() => import('./pages/ProgressPage').then((m) => m.ProgressPage));
export const ClockPage = page(() => import('./pages/ClockPage').then((m) => m.ClockPage));
export const SettingsPage = page(() => import('./pages/SettingsPage').then((m) => m.SettingsPage));
export const WinPage = page(() => import('./pages/WinPage').then((m) => m.WinPage));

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
  ]);
