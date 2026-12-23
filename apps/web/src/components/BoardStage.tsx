import { useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import './board-stage.css';

/** The same width as in board-stage.css, where the panel moves beside the board. */
const beside = window.matchMedia('(min-width: 60rem)');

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
 * the order: top, board, bottom, panel, side.
 */
export function BoardStage({
  top,
  board,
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
      <aside className="stage-panel" aria-label={panelLabel}>
        {panel}
      </aside>
      {side && (
        <div className="stage-side">
          <div className="stage-side-card">{side}</div>
        </div>
      )}
    </div>
  );
}
