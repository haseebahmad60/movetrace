import { useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import { usePref } from '../settings/prefs';
import './board-stage.css';

/** The same size as in board-stage.css, where the panel moves beside the board. */
const beside = window.matchMedia('(min-width: 60rem) and (min-height: 30.01rem)');

/**
 * Whether the panel is beside the board. For something that belongs in the panel there, but
 * above the board on a phone, such as what a puzzle asks. CSS alone can't move it.
 */
export function useRoomBesideBoard(): boolean {
  return useSyncExternalStore(
    (changed) => {
      beside.addEventListener('change', changed);
      return () => beside.removeEventListener('change', changed);
    },
    () => beside.matches,
  );
}

/**
 * The layout for every page about one board (decision D-140): the board in the middle of
 * the window and as tall as the window allows, the tools in a panel on its right, and what
 * the position belongs to on its left. Nothing sits under the board, so it gets the height.
 *
 * On a narrower window the left side moves below. On a phone everything is one column, in
 * the order: top, board, bottom, actions, panel, side. On its side a phone keeps that order in a
 * column beside the board (D-625).
 */
export function BoardStage({
  top,
  board,
  actions,
  bottom,
  panel,
  panelLabel,
  side,
  onKeyDown,
  label,
}: {
  /** Above the board on small screens, in the top left corner on wide ones. */
  top?: ReactNode;
  /** A <Board size="large">, or an <EngineBoard> with one in it. */
  board: ReactNode;
  /**
   * The buttons for what you do next. They never move, whatever the panel says (D-474): at the
   * foot of the panel, or right under the board where the panel is further down.
   */
  actions?: ReactNode;
  /** Below the board on small screens, in the bottom left corner on wide ones. */
  bottom?: ReactNode;
  /** The tools: step buttons, notes, moves. Scrolls by itself on wide screens. */
  panel: ReactNode;
  panelLabel: string;
  /** What can wait: the graph, related games. Left of the board, or last. */
  side?: ReactNode;
  /** With this, the stage can take the focus and answers keys such as the arrows. */
  onKeyDown?: (ev: KeyboardEvent) => void;
  label?: string;
}) {
  const beside = useRoomBesideBoard();
  const foot = actions && <div className="stage-actions">{actions}</div>;
  return (
    <div
      className="board-stage"
      tabIndex={onKeyDown ? 0 : undefined}
      role={onKeyDown ? 'group' : undefined}
      onKeyDown={onKeyDown}
      aria-label={label}
    >
      {top && <div className="stage-top">{top}</div>}
      <div className="stage-board" data-board-column>
        {board}
      </div>
      {bottom && <div className="stage-bottom">{bottom}</div>}
      {!beside && foot}
      <aside className="stage-panel" aria-label={panelLabel}>
        <div className="stage-scroll">{panel}</div>
        {beside && foot}
      </aside>
      {side && (
        <div className="stage-side">
          <div className="stage-side-card">{side}</div>
        </div>
      )}
    </div>
  );
}

/** An empty board where the real one will be, so nothing moves when it comes. */
export function BoardPlaceholder({ children }: { children?: ReactNode }) {
  return (
    <div
      className="board-frame large fit board-placeholder board-swatch"
      data-board={usePref('boardColors')}
      role="status"
    >
      {children}
    </div>
  );
}
