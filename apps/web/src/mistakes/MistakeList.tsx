import { MOTIF_LABEL, sideToMove } from '@movetrace/core';
import type { StoredMistake } from '../data/db';
import { KIND_LABEL } from './MistakeDetail';
import { useFollowCurrent } from '../review/useFollowCurrent';

/** "12." for White's 12th move, "12..." for Black's. */
export function moveLabel(m: StoredMistake): string {
  const black = sideToMove(m.fenBefore) === 'black';
  // One ply more in a game set up with Black to move, whose move 1 has no White half.
  const ply = black === (m.ply % 2 === 1) ? m.ply : m.ply + 1;
  return `${Math.floor(ply / 2) + 1}${black ? '...' : '.'}`;
}

/** The mistakes beside the board, to pick the next one without going back to the table. */
export function MistakeList({
  mistakes,
  selected,
  onSelect,
}: {
  mistakes: StoredMistake[];
  /** The open one, or null on the list page. */
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const list = useFollowCurrent(mistakes.findIndex((m) => m.id === selected));
  return (
    <ol className="spot-list mistake-list" ref={list} aria-label="Your mistakes">
      {mistakes.map((m) => {
        const active = m.id === selected;
        return (
          <li key={m.id}>
            <button
              type="button"
              className={active ? 'spot-item active current' : 'spot-item'}
              aria-pressed={active}
              onClick={() => onSelect(m.id)}
            >
              <span className="spot-item-top">
                <strong>
                  {moveLabel(m)} {m.playedSan}
                </strong>
                <span className={`small kind-${m.kind}`}>{KIND_LABEL[m.kind]}</span>
                <span className="spot-cost" title="Your chance of winning before and after">
                  {Math.round(m.winBefore)}% → {Math.round(m.winAfter)}%
                </span>
              </span>
              <span className="muted small">
                {[m.phase, ...m.motifs.map((x) => MOTIF_LABEL[x].toLowerCase())].join(', ')}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
