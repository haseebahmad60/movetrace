import { useEffect, useState } from 'react';
import {
  capturedBy,
  isPracticeTheme,
  PRACTICE_LABEL,
  PRACTICE_THEMES,
  praiseFor,
  type PracticeTheme,
} from '@movetrace/core';
import { AutoNextNote, useAutoNext } from '../components/AutoNext';
import { Board, MoveInput } from '../components/Board';
import { BoardStage, useRoomBesideBoard } from '../components/BoardStage';
import { LinePanel, PlayLineButton } from '../components/LinePanel';
import { Line, type ShownMove } from '../components/PuzzleExplanation';
import { LineSteps, Reasons, RIGHT_FILL, sanOf } from '../components/puzzle-parts';
import { useLineWalk } from '../components/useLineWalk';
import { lineHere } from '../line-walk';
import { PRACTICE_SET, usePractice } from '../components/usePractice';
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
  /** After the puzzle: a move of the solution, shown on the board. */
  const [shown, setShown] = useState<ShownMove | null>(null);
  /** After the puzzle: playing the solution on the board (D-380). */
  const walk = useLineWalk();
  const roomBeside = useRoomBesideBoard();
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
  const top = (
    <div className="puzzle-top">
      <h1>Lichess puzzles</h1>
      <div className="row puzzle-bar">
        <ThemePicker theme={theme} topics={topics} />
        {phase !== 'set-done' && (
          <span className="muted">
            Puzzle {Math.min(p.results.length + (over ? 0 : 1), PRACTICE_SET)} of {PRACTICE_SET}
          </span>
        )}
      </div>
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
        {top}
        <div className="card" data-testid="practice-summary">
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
      </section>
    );
  }

  if (phase === 'empty' || phase === 'offline')
    return (
      <section className="page-column">
        {top}
        <div className="card" data-testid="practice-empty">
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
  const canMove = phase === 'solving';
  const last = p.moves.at(-1) ?? puzzle?.opening ?? null;
  /** The position after the last move on the board. */
  const boardFen = () => {
    if (walk.fen) return walk.fen;
    if (shown) return shown.fen;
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

  const prompt = (
    <div className="puzzle-prompt">
      <p>
        Find the best move for {side === 'black' ? 'Black' : 'White'}.
        {p.total > 1 && (
          <span className="muted">
            {' '}
            Move {Math.min(p.found + 1, p.total)} of {p.total}.
          </span>
        )}
      </p>
      {p.total > 1 && <LineSteps done={p.found} total={p.total} />}
    </div>
  );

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
          <>
            {top}
            {!roomBeside && puzzle && prompt}
          </>
        }
        board={
          puzzle && phase !== 'loading' ? (
            <Board
              key={puzzle.id}
              size="large"
              moveInput={false}
              fen={boardFen()}
              orientation={side}
              onMove={canMove ? (uci) => void p.answer(uci) : canFollow ? follow : walk.onMove}
              celebrate={phase === 'solved'}
              badge={
                (phase === 'replying' || phase === 'solved') && !shown && !walk.active && last
                  ? { square: last.slice(2, 4), text: '✓', fill: RIGHT_FILL }
                  : null
              }
              arrow={walk.active ? walk.arrow : phase === 'failed' && !shown ? best : null}
              lastMove={
                walk.active ? walk.lastMove : shown ? shown.uci : phase === 'intro' ? null : last
              }
              hint={canMove && p.hinted && best ? best.slice(0, 2) : null}
              label={`Puzzle position. Your opponent just played ${sanOf(puzzle.before, puzzle.opening)}.`}
            />
          ) : (
            <div className="board-frame large fit board-placeholder" role="status">
              <p className="muted">Getting the puzzle ready...</p>
            </div>
          )
        }
        panelLabel="Puzzle"
        panel={
          <>
            {roomBeside && puzzle && prompt}
            <div aria-live="polite">
              {phase === 'solving' && p.refused && fen && (
                <div data-testid="try-again">
                  {p.refused.close ? (
                    <p className="result-draw">
                      {sanOf(fen, p.refused.uci)} is playable, but there is a better move. It
                      doesn&apos;t count as a miss, so keep looking.
                    </p>
                  ) : (
                    <>
                      <p className="result-draw">
                        Not {sanOf(fen, p.refused.uci)}. Try again: one more chance.
                      </p>
                      <Reasons why={p.refused.why} />
                    </>
                  )}
                </div>
              )}
              {phase === 'checking' && <p className="muted">Checking your move...</p>}
              {phase === 'replying' && (
                <p className="result-win">Right! Your opponent answers...</p>
              )}
              {phase === 'solved' && puzzle && <Solved p={p} />}
              {phase === 'failed' && fen && best && (
                <>
                  <p className="result-loss" data-testid="puzzle-failed">
                    Not solved. The move was {sanOf(fen, best)}: the arrow shows it.
                  </p>
                  {p.refused && !p.refused.close && (
                    <Reasons why={[`You tried ${sanOf(fen, p.refused.uci)}.`, ...p.refused.why]} />
                  )}
                </>
              )}
            </div>
            {over && puzzle && (
              <>
                <p>
                  <button type="button" onClick={next}>
                    {p.results.length >= PRACTICE_SET ? 'Finish the set' : 'Next puzzle'}
                  </button>{' '}
                  <span className="muted small">or press N</span>
                </p>
                <AutoNextNote auto={auto} solved={phase === 'solved'} />
                {walk.active ? (
                  <LinePanel walk={walk} back="Back to the solution" />
                ) : (
                  <>
                    <Line
                      title="The solution"
                      name="best"
                      steps={p.solution}
                      shown={shown}
                      onShow={setShown}
                    />
                    <PlayLineButton
                      onClick={() => {
                        setShown(null);
                        walk.begin(solution[0]!);
                      }}
                    />
                  </>
                )}
                <p className="small">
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
            {canMove && fen && (
              <>
                <div className="row">
                  <button
                    type="button"
                    className="secondary"
                    data-testid="hint"
                    disabled={p.hinted}
                    onClick={p.hint}
                    title="Rings the piece to move. A solve with a hint counts as half."
                  >
                    {p.hinted ? 'Move the ringed piece' : 'Hint'}
                  </button>
                  <button type="button" className="secondary" onClick={p.giveUp}>
                    Show the answer
                  </button>
                  <button type="button" className="secondary" onClick={p.skip}>
                    Skip
                  </button>
                </div>
                <MoveInput fen={fen} onMove={(uci) => void p.answer(uci)} />
              </>
            )}
          </>
        }
        side={about}
      />
    </section>
  );
}

function Solved({ p }: { p: ReturnType<typeof usePractice> }) {
  const puzzle = p.puzzle!;
  const praise = praiseFor({
    fen: puzzle.fen,
    moves: p.moves,
    line: puzzle.solution,
    // There is no move from a game of the player's to compare with.
    playedUci: '',
    winBefore: 0,
    winAfter: 0,
    usedHelp: p.usedHelp,
    previous: { uci: puzzle.opening, captured: capturedBy(puzzle.before, puzzle.opening) },
  });
  return (
    <div
      className={p.usedHelp ? 'solved-card helped' : 'solved-card'}
      data-testid="puzzle-solved"
      role="status"
    >
      <h2>
        <span aria-hidden="true">✓</span> {praise.title}
      </h2>
      {/* In a longer line only what it won in the end ("You won a rook") is worth saying. What
          the first move did can be far from the point. */}
      {(p.total === 1 || praise.did.startsWith('You ')) && (
        <p>
          <strong>{praise.did}</strong>
        </p>
      )}
    </div>
  );
}
