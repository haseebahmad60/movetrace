import { useEffect, useState } from 'react';
import {
  capturedBy,
  isPracticeTheme,
  PRACTICE_LABEL,
  PRACTICE_THEMES,
  praiseFor,
  type PracticeTheme,
} from '@movetrace/core';
import { Board, MoveInput } from '../components/Board';
import { BoardPlaceholder, BoardStage, useRoomBesideBoard } from '../components/BoardStage';
import { LineButtons, LineMoves, LineStatus, PlayLineButton } from '../components/LinePanel';
import { MoveLine } from '../components/MoveLine';
import {
  NextButton,
  PuzzleCount,
  PuzzleStatus,
  Reasons,
  RIGHT_FILL,
  sanOf,
  SolveButtons,
} from '../components/puzzle-parts';
import { useAutoNext } from '../components/useAutoNext';
import { useLineWalk, type LineWalk } from '../components/useLineWalk';
import { lineHere } from '../line-walk';
import { PRACTICE_SET, usePractice, type PracticePhase } from '../components/usePractice';
import { go, hrefFor } from '../nav';
import { bestTopic, loadTopics, type PracticeTopics } from '../practice';
import { play } from '../puzzles';
import { useReport } from '../report';

/**
 * Puzzles from Lichess that train the player's weak spots (D-300). `choice` is a theme, or
 * "auto" for the one that fits best.
 */
export function PracticePage({ choice }: { choice: string | null }) {
  const topics = useReport(loadTopics, 'Lichess practice');
  const chosen = isPracticeTheme(choice) ? choice : null;
  // The first answer stays: new analyses must not swap the theme in the middle of a set.
  const [auto, setAuto] = useState<PracticeTheme | null>(null);
  if (!chosen && !auto && topics) setAuto(bestTopic(topics));
  const theme = chosen ?? auto;
  if (!theme)
    return (
      <section className="page-column">
        <h1>Lichess puzzles</h1>
        <p className="muted" role="status">
          Finding what fits you...
        </p>
      </section>
    );
  return <PracticeSet key={theme} theme={theme} topics={topics} />;
}

/** Why this theme, in one or two sentences. Only what the player's own games show. */
function whyText(theme: PracticeTheme, topics: PracticeTopics | undefined): string {
  if (!topics) return '';
  const weak = topics.weak.find((w) => w.theme === theme);
  if (weak) return `A weak spot of yours. ${weak.insight.text}`;
  const i = topics.costly.findIndex((t) => t.theme === theme);
  const cost = topics.costly[i];
  if (!cost) return '';
  const count = `It played a part in ${cost.mistakes} of your mistakes in your last ${topics.games} analyzed games`;
  if (i > 0) return `${count}.`;
  return `${count}, and cost you more than any other tactic.${topics.weak.length ? '' : ' Compared with your opponents, no weak spot is clear.'}`;
}

/** The themes, the ones that fit the player first. */
function ThemePicker({ theme, topics }: { theme: PracticeTheme; topics?: PracticeTopics }) {
  const weak = topics?.weak.map((w) => w.theme) ?? [];
  const costly = (topics?.costly.map((t) => t.theme) ?? [])
    .filter((t) => !weak.includes(t))
    .slice(0, 3);
  const rest = PRACTICE_THEMES.filter((t) => !weak.includes(t) && !costly.some((c) => c === t));
  const group = (label: string, list: readonly PracticeTheme[]) =>
    list.length > 0 && (
      <optgroup label={label}>
        {list.map((t) => (
          <option key={t} value={t}>
            {PRACTICE_LABEL[t]}
          </option>
        ))}
      </optgroup>
    );
  return (
    <label>
      Theme
      <select
        data-testid="practice-theme"
        value={theme}
        onChange={(e) => go('puzzles', { lichess: e.target.value })}
      >
        {group('Your weak spots', weak)}
        {group('Cost you the most', costly)}
        {group(weak.length || costly.length ? 'More themes' : 'Themes', rest)}
      </select>
    </label>
  );
}

function PracticeSet({ theme, topics }: { theme: PracticeTheme; topics?: PracticeTopics }) {
  const p = usePractice(theme);
  const { puzzle, phase, fen, best } = p;
  /** After the puzzle: the move of the solution shown on the board, by its place in it. */
  const [shown, setShown] = useState<number | null>(null);
  /** After the puzzle: playing the solution on the board (D-380). */
  const walk = useLineWalk();
  const roomBeside = useRoomBesideBoard();
  /** The last move was typed: then the box has the cursor on the next puzzle too. */
  const [typing, setTyping] = useState(false);
  const over = phase === 'solved' || phase === 'failed';

  const next = () => {
    setShown(null);
    walk.stop();
    p.next();
  };
  const auto = useAutoNext(phase === 'solved' ? (puzzle?.id ?? null) : null, next);

  // Keyboard: N or Enter for the next puzzle, as on the page with your own puzzles.
  useEffect(() => {
    if (!over) return;
    const onKey = (e: KeyboardEvent) => {
      const onControl = e.target instanceof Element && e.target.closest('button, a, select');
      // Typing a move of the line, or a letter to pick a theme, must not skip the puzzle.
      if (e.target instanceof Element && e.target.closest('.move-input, select')) return;
      if (e.key === 'n' || e.key === 'N' || (e.key === 'Enter' && !onControl)) next();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const level = p.results.at(-1)?.after;
  const why = whyText(theme, topics);
  const title = <h1>Lichess puzzles</h1>;
  const picker = (
    <div className="puzzle-filters">
      <ThemePicker theme={theme} topics={topics} />
    </div>
  );
  const about = (
    <div className="practice-about" data-testid="practice-about">
      {why && <p className="small">{why}</p>}
      <p className="muted small">
        From other people&apos;s games on Lichess, near your level. They give no XP and don&apos;t
        change your puzzle rating.
      </p>
      <p className="small">
        <a href={hrefFor('puzzles')}>Back to the puzzles from your games</a>
      </p>
    </div>
  );

  if (phase === 'set-done') {
    const solved = p.results.filter((r) => r.solved).length;
    const from = Math.round(p.results[0]!.before.rating);
    const to = Math.round(level!.rating);
    return (
      <section className="page-column">
        {title}
        <div className="panel" data-testid="practice-summary">
          <h2>{PRACTICE_LABEL[theme]}: set done</h2>
          <p>
            You solved <strong>{solved}</strong> of {p.results.length} without help. The next ones
            are {to > from ? 'a bit harder' : to < from ? 'a bit easier' : 'about as hard'}: your
            level on Lichess&apos;s puzzle scale went from {from} to {to}.
          </p>
          <p className="muted small">The ones you missed can come back from tomorrow on.</p>
          <div className="row">
            <button type="button" onClick={() => go('puzzles')}>
              Puzzles from your games
            </button>
            <button type="button" className="secondary" onClick={p.newSet}>
              {PRACTICE_SET} more
            </button>
          </div>
        </div>
        {picker}
      </section>
    );
  }

  if (phase === 'empty' || phase === 'offline')
    return (
      <section className="page-column">
        {title}
        {picker}
        <div className="panel" data-testid="practice-empty">
          {phase === 'empty' ? (
            <p>
              You did every puzzle of this theme near your level. The ones you missed come back
              tomorrow. Pick another theme above, or go on with your own.
            </p>
          ) : (
            <>
              <p>The puzzles could not be loaded. They need an internet connection.</p>
              <button type="button" onClick={() => void p.retry()}>
                Try again
              </button>
            </>
          )}
        </div>
        {about}
      </section>
    );

  const side = fen?.split(' ')[1] === 'b' ? 'black' : 'white';
  const canMove = phase === 'solving' && !p.refusedBoard;
  const last = p.moves.at(-1) ?? puzzle?.opening ?? null;
  const shownStep = shown === null ? undefined : p.solution[shown];
  /** The position after the last move on the board. */
  const boardFen = () => {
    if (walk.fen) return walk.fen;
    if (shownStep) return shownStep.fen;
    if (phase === 'intro') return puzzle!.before;
    const mine = p.moves.length % 2 === 1;
    if (!mine || phase === 'failed') return p.moves.length ? currentFen() : puzzle!.fen;
    return play(currentFen(), p.moves.at(-1)!).fen();
  };
  /** The position in front of the player's last move, or the one to solve. */
  const currentFen = () => {
    const before = p.moves.length - (p.moves.length % 2);
    return before === 0 ? puzzle!.fen : p.solution[before - 1]!.fen;
  };

  const solution = puzzle ? [{ start: puzzle.fen, steps: p.solution }] : [];
  /** A piece moved after the puzzle: go on with the solution from the position on the board. */
  const follow = (uci: string) => {
    const here = lineHere(solution, boardFen(), uci);
    if (here) walk.begin(here.line, here.done, uci);
  };
  const canFollow = over && !walk.active && lineHere(solution, boardFen()) !== null;

  return (
    <section
      className="puzzle"
      data-testid="practice"
      data-status={phase}
      data-id={puzzle?.id}
      data-fen={fen ?? ''}
      data-best={best ?? ''}
    >
      <BoardStage
        top={
          roomBeside ? (
            <div className="stage-title">{title}</div>
          ) : (
            <>
              <h1 className="sr-only">Lichess puzzles</h1>
              <div className="puzzle-set">
                <p>
                  <strong>Lichess puzzles.</strong> {PRACTICE_LABEL[theme]}
                </p>
                <a href={hrefFor('puzzles')}>Your own</a>
              </div>
              <PracticeStatus p={p} walk={walk} side={side} />
            </>
          )
        }
        board={
          puzzle && phase !== 'loading' ? (
            <Board
              key={puzzle.id}
              size="large"
              moveInput={false}
              fen={p.refusedBoard?.fen ?? boardFen()}
              orientation={side}
              onMove={canMove ? (uci) => void p.answer(uci) : canFollow ? follow : walk.onMove}
              celebrate={phase === 'solved'}
              badge={
                p.refusedBoard?.badge ??
                walk.badge ??
                ((phase === 'replying' || phase === 'solved') && !shownStep && !walk.active && last
                  ? { square: last.slice(2, 4), text: '✓', fill: RIGHT_FILL }
                  : null)
              }
              arrow={
                walk.active
                  ? walk.arrow
                  : phase === 'failed' && !shownStep && !p.refusedBoard
                    ? best
                    : null
              }
              lastMove={
                p.refusedBoard
                  ? p.refusedBoard.lastMove
                  : walk.active
                    ? walk.lastMove
                    : shownStep
                      ? shownStep.uci
                      : phase === 'intro'
                        ? null
                        : last
              }
              hint={phase === 'solving' && p.hinted && best ? best.slice(0, 2) : null}
              label={`Puzzle position. Your opponent just played ${sanOf(puzzle.before, puzzle.opening)}.`}
            />
          ) : (
            <BoardPlaceholder />
          )
        }
        actions={
          walk.active ? (
            <LineButtons walk={walk} />
          ) : over ? (
            <NextButton auto={auto} onNext={next}>
              {p.results.length >= PRACTICE_SET ? 'Finish the set' : 'Next puzzle'}
            </NextButton>
          ) : (
            <SolveButtons
              hinted={p.hinted}
              busy={phase !== 'solving'}
              onHint={p.hint}
              onAnswer={p.giveUp}
              onSkip={p.skip}
            />
          )
        }
        panelLabel="Puzzle"
        panel={
          <>
            {roomBeside && <PracticeStatus p={p} walk={walk} side={side} />}
            {!over && fen && phase !== 'loading' && (
              <>
                {p.refused && <Reasons why={p.refused.why} />}
                <MoveInput
                  fen={fen}
                  autoFocus={typing}
                  onMove={(uci) => {
                    setTyping(true);
                    void p.answer(uci);
                  }}
                />
              </>
            )}
            {over && puzzle && (
              <>
                {phase === 'failed' && p.refused && !p.refused.close && fen && (
                  <Reasons why={[`You tried ${sanOf(fen, p.refused.uci)}.`, ...p.refused.why]} />
                )}
                {walk.active ? (
                  <LineMoves walk={walk} />
                ) : (
                  <div>
                    <MoveLine
                      title="The solution"
                      steps={p.solution}
                      first="move-good"
                      current={shown}
                      onPick={setShown}
                    />
                    <PlayLineButton
                      onClick={() => {
                        setShown(null);
                        walk.begin(solution[0]!);
                      }}
                    />
                  </div>
                )}
                <p className="muted small">
                  Difficulty {puzzle.rating}, measured on Lichess.{' '}
                  <a
                    href={`https://lichess.org/training/${puzzle.id}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open it there
                  </a>
                </p>
              </>
            )}
          </>
        }
        side={
          <>
            {picker}
            {about}
          </>
        }
      />
    </section>
  );
}

/** The phases with a puzzle on the board. */
const isAsking = (p: PracticePhase): p is Exclude<PracticePhase, (typeof NO_PUZZLE)[number]> =>
  !(NO_PUZZLE as readonly PracticePhase[]).includes(p);
const NO_PUZZLE = ['loading', 'empty', 'offline', 'set-done'] as const;

/** What to do, and how it went. */
function PracticeStatus({
  p,
  walk,
  side,
}: {
  p: ReturnType<typeof usePractice>;
  walk: LineWalk;
  side: 'white' | 'black';
}) {
  const { puzzle, phase, fen, best, refused } = p;
  if (walk.active) return <LineStatus walk={walk} />;
  // Keeps its place while the next one loads.
  if (!puzzle || !fen || !best || !isAsking(phase)) return <div className="board-status" />;
  const praise =
    phase === 'solved'
      ? praiseFor({
          fen: puzzle.fen,
          moves: p.moves,
          line: puzzle.solution,
          // There is no move from a game of the player's to compare with.
          playedUci: '',
          usedHelp: p.usedHelp,
          previous: { uci: puzzle.opening, captured: capturedBy(puzzle.before, puzzle.opening) },
        })
      : null;
  return (
    <PuzzleStatus
      side={side}
      phase={phase}
      answer={sanOf(fen, best)}
      praise={
        praise && {
          title: praise.title,
          // In a longer line only what it won in the end ("You won a rook") is worth saying.
          // What the first move did can be far from the point.
          did: p.total === 1 || praise.did.startsWith('You ') ? praise.did : '',
        }
      }
      helped={p.usedHelp}
      refused={refused && { san: sanOf(fen, refused.uci), close: refused.close }}
      hinted={p.hinted}
    >
      <PuzzleCount
        no={Math.min(p.results.length + 1, PRACTICE_SET)}
        of={PRACTICE_SET}
        move={Math.min(p.found + 1, p.total)}
        moves={p.total}
      />
    </PuzzleStatus>
  );
}
