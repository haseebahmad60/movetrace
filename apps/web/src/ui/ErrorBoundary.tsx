import { Component, type ReactNode } from 'react';
import { isLoadError } from '../update';
import { reportError } from '../errors';

/**
 * Catches an error while a page draws, so one broken page shows a message instead of
 * leaving the whole site blank (decision D-054). The rest of the app keeps working.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error) {
    reportError(error, 'Drawing a page');
  }

  override render() {
    if (!this.state.error) return this.props.children;
    // Reached when the page could not reload itself (D-195): offline, or games are analyzing.
    if (isLoadError(this.state.error))
      return (
        <section role="alert" data-testid="page-error">
          <h1>This page could not be loaded</h1>
          <p>
            Movetrace was probably updated while this tab was open, or your connection dropped.
            Reload to get the newest version. Your data is safe.
          </p>
          <p className="muted small">
            If games are being analyzed, the reload stops that. Finished games are saved, and the
            Games page continues with the rest.
          </p>
          <button type="button" onClick={() => window.location.reload()}>
            Reload the page
          </button>
        </section>
      );
    return (
      <section role="alert" data-testid="page-error">
        <h1>This page ran into a problem</h1>
        <p>The rest of Movetrace still works. Your data is safe.</p>
        <p className="muted small">{this.state.error.message}</p>
        <button type="button" onClick={() => window.location.reload()}>
          Reload the page
        </button>
      </section>
    );
  }
}
