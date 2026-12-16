import { Component, type ReactNode } from 'react';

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
    console.error(error);
  }

  override render() {
    if (!this.state.error) return this.props.children;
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
