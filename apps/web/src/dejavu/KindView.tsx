import { useMemo, useState, type ReactNode } from 'react';
import {
  explainMistake,
  KIND_FROM_MOVE,
  lineSteps,
  MOTIF_LABEL,
  MOTIF_MEANING,
  moveNumber,
  sideToMove,
  type Mistake,
  type MistakeGroup,
  type Phase,
} from '@movetrace/core';
import { Board } from '../board/Board';
import { BoardStage, useRoomBesideBoard } from '../board/BoardStage';
import { EngineBoard, EngineLine, useLiveEngine } from '../board/EngineView';
import { BoardStatus } from '../puzzles/puzzle-parts';
import { hrefFor } from '../ui/nav';
import { Switcher } from '../ui/Switcher';
import { useInSight } from './SpotList';
import { moveNo, plural } from './text';

/** The same tactic gone wrong in different positions (D-659), one position after the other. */
export function KindView({
  group,
  games,
  phase,
  top,
  side,
  onPractice,
}: {
  group: MistakeGroup;
  /** How many analyzed games were looked at. */
  games: number;
  /** The phase the page is filtered to. */
  phase: Phase | null;
  /** The page title, and the list of groups, for the board layout. */
  top: ReactNode;
  side: ReactNode;
  onPractice: () => void;
}) {
  const [at, setAt] = useState(0);
  const { newest } = group;
  // A new analysis can make the list shorter.
  const index = Math.min(at, newest.length - 1);
  const m = newest[index]!;
  const color = sideToMove(m.fenBefore);
  const engine = useLiveEngine(m.fenBefore);
  const roomBeside = useRoomBesideBoard();
  const arrows = useMemo(() => arrowsFor(m), [m]);
  const why = useMemo(() => explainMistake(m), [m]);
  const best = lineSteps(m.fenBefore, [m.bestUci])[0]?.san;
  const label = MOTIF_LABEL[group.motif];
  const status = (
    <BoardStatus side={color} label="mistake" title={`${label}: ${m.playedSan}`}>
      Move {moveNumber(m.ply)} as {color === 'white' ? 'White' : 'Black'}
    </BoardStatus>
  );
  return (
    <BoardStage
      top={
        <>
          {top}
          {!roomBeside && status}
        </>
      }
      side={side}
      panelLabel="This mistake"
      board={
        <EngineBoard engine={engine} orientation={color}>
          <Board
            size="large"
            fen={m.fenBefore}
            orientation={color}
            arrows={arrows}
            label={`The position at move ${moveNo(m.ply)} You play ${color}.`}
          />
        </EngineBoard>
      }
      actions={
        <button type="button" className="big-button" onClick={onPractice}>
          Practice these as puzzles
        </button>
      }
      panel={
        <div className="spot-panel" data-testid="kind">
          {roomBeside && status}
          <Switcher
            what="position"
            at={index}
            of={newest.length}
            onPick={setAt}
            testId="kind-switch"
          >
            {newest.length < group.count ? 'Newest ' : 'Position '}
            {index + 1} of {newest.length}
          </Switcher>
          <p data-testid="kind-summary">
            This went wrong in {group.games} of your {plural(games, 'analyzed game')}, from move{' '}
            {KIND_FROM_MOVE} on{phase && `, in the ${phase}`}. Each time it lost about{' '}
            {Math.round(group.averageLoss)}% win chance.
          </p>
          <p className="muted small">
            {label}: {MOTIF_MEANING[group.motif]}
          </p>
          <div data-testid="kind-why">
            {best && (
              <p>
                Better here: <strong className="result-win">{best}</strong>. Why not {m.playedSan}?
              </p>
            )}
            <ul className="why">
              {why.sentences.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </div>
          <p className="small leak-links">
            <a href={hrefFor('review', { game: m.gameId, ply: String(m.ply) })}>
              See it in the game
            </a>
          </p>
          <EngineLine engine={engine} />
        </div>
      }
    />
  );
}

/** Red for the move that was played, green for the best one. */
const arrowsFor = (m: Mistake) => [
  { uci: m.playedUci, brush: 'red' as const },
  { uci: m.bestUci, brush: 'green' as const },
];

/** The groups on the left, the one from most games first. */
export function KindList({
  groups,
  selected,
  onSelect,
}: {
  groups: MistakeGroup[];
  selected: MistakeGroup;
  onSelect: (g: MistakeGroup) => void;
}) {
  const openRow = useInSight(selected.motif);
  return (
    <>
      <ol className="spot-list" aria-label="Kinds of mistakes">
        {groups.map((g) => (
          <li key={g.motif}>
            <button
              ref={g === selected ? openRow : undefined}
              type="button"
              className={g === selected ? 'spot-item active' : 'spot-item'}
              aria-pressed={g === selected}
              onClick={() => onSelect(g)}
            >
              <span className="spot-item-top">
                <strong>{MOTIF_LABEL[g.motif]}</strong>
                <span className="spot-cost" title="Win chance lost each time">
                  −{Math.round(g.averageLoss)}%
                </span>
              </span>
              <span className="muted small">{plural(g.games, 'game')}</span>
            </button>
          </li>
        ))}
      </ol>
      <p className="muted small">Mistakes without a clear tactic are not in these groups.</p>
    </>
  );
}
