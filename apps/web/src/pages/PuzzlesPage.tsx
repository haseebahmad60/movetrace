import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  capturedBy,
  describeFilter,
  filterToParams,
  PROVISIONAL_RD,
  PUZZLE_THEMES,
  THEME_LABEL,
  type PuzzleTheme,
  type Rating,
  type ReviewState,
  isEmptyFilter,
  lineSteps,
  praiseFor,
  sessionLength,
  SESSIONS,
  summarizeSession,
  type MistakeFilter,
  type Puzzle,
  type SessionId,
  type SessionResult,
} from '@movetrace/core';
import { Board, MoveInput } from '../components/Board';
import { BoardStage, useRoomBesideBoard } from '../components/BoardStage';
import { AutoNextNote, useAutoNext } from '../components/AutoNext';
import { LinePanel } from '../components/LinePanel';
import { useLineWalk } from '../components/useLineWalk';
import { lineHere, type WalkLine } from '../line-walk';
import { PuzzleExplanation, type ShownMove } from '../components/PuzzleExplanation';
import { LineSteps, Reasons, RIGHT_FILL, sanOf } from '../components/puzzle-parts';
import { LichessMore } from '../components/LichessMore';
import { SessionEnd, SessionPicker } from '../components/TrainingSessions';
import { dueIn } from '../dates';
import { db } from '../db';
import { preparePuzzle } from '../explain';
import { heavy } from '../heavy';
import { go } from '../nav';
import { loadPuzzleQueue, type PuzzleOrder, type QueuedPuzzle } from '../puzzle-queue';
import {
  firstStep,
  judgeMove,
  loadPuzzleRating,
  openingMove,
  nextStep,
  play,
  recordAttempt,
  type LineStep,
} from '../puzzles';
import { lastRepeated } from '../repeated';
import { useReport } from '../report';
import { skipPuzzle } from '../skips';
import { flushSync } from '../sync';
import { reportError } from '../errors';

/**
 * solving: waiting for the player's move. checking: the engine is judging it.
 * replying: the move was right and the engine is playing the opponent's answer.
 * A first wrong move goes back to solving with a "try again" note; the second fails (D-055).
 * A move that keeps the result, when a clearly better one exists, is not counted (D-190).
 */
type Status = 'solving' | 'checking' | 'replying' | 'solved' | 'failed';

const KIND_LABEL = {
  blunder: 'You blundered here',
  mistake: 'You made a mistake here',
  missed_win: 'You missed a win here',
};

export interface PuzzlesPageProps {
  /** Practice only these mistakes (a weak spot, a tactic, a deja vu pattern, a game). */
  filter?: MistakeFilter;
  onClearFilter?: () => void;
  /** A structured training session: a short set with a summary at the end. */
  session?: SessionId | null;
  /** The puzzle to start with: the one the home page shows. */
  first?: string | null;
}

const NO_FILTER: MistakeFilter = {};

/** How long the position before the opponent's last move shows before it is played. */
const INTRO_MS = 500;
/** A right move stays on the board at least this long before the opponent answers. */
const REPLY_MS = 600;

export function PuzzlesPage({
  filter = NO_FILTER,
  onClearFilter,
  session = null,
  first = null,
}: PuzzlesPageProps) {
  const focus = !isEmptyFilter(filter);
  const sessionDef = SESSIONS.find((s) => s.id === session);
  /** What happened in this session so far, for the summary. */
  const [results, setResults] = useState<SessionResult[]>([]);
  const [ended, setEnded] = useState(false);
  const summary = useMemo(() => summarizeSession(results), [results]);
  const [order, setOrder] = useState<PuzzleOrder>('shuffled');
  const [queue, setQueue] = useState<QueuedPuzzle[] | null>(null);
  /** Puzzles that got their engine line here, by id (preparePuzzle). */
  const [prepared, setPrepared] = useState<ReadonlyMap<string, Puzzle>>(new Map());
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<Status>('solving');
  const [step, setStep] = useState<LineStep | null>(null);
  /** Which move of the line the player is on, counting from 1. */
  const [moveNo, setMoveNo] = useState(1);
  const [played, setPlayed] = useState<string | null>(null);
  /** The last move on the board, to highlight: the player's or the engine's reply. */
  const [lastMove, setLastMove] = useState<string | null>(null);
  const [gameUrl, setGameUrl] = useState<string | null>(null);
  /**
   * The opponent's move that led to the puzzle. The board starts before it, plays it
   * (playing: true), then the player moves. Its id says which puzzle it belongs to: the
   * board waits for it, so a new puzzle never slides in from the wrong position.
   */
  const [intro, setIntro] = useState<{
    id: string;
    move: { fenBefore: string; uci: string } | null;
    playing: boolean;
  } | null>(null);
  /** On a phone the filters fold away, so the puzzle comes first. */
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [xp, setXp] = useState<number | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);
  /** Wrong moves so far in this puzzle. One is forgiven; two fail it. */
  const [wrong, setWrong] = useState(0);
  /** The square of the piece to move, once the player asks for a hint. */
  const [hint, setHint] = useState<string | null>(null);
  /** A hint was used on any move of this puzzle. */
  const [helped, setHelped] = useState(false);
  /** The last wrong move and what the engine found against it (D-084). */
  const [refused, setRefused] = useState<{
    san: string;
    close: boolean;
    inGame: boolean;
    why: string[];
  } | null>(null);
  /** After the puzzle: a move of the explanation's lines, shown on the board. */
  const [shown, setShown] = useState<ShownMove | null>(null);
  /** After the puzzle: playing one of the lines on the board (D-380). */
  const walk = useLineWalk();
  const stopWalk = walk.stop;
  /** Every move of this puzzle so far, the opponent's replies too, for the praise. */
  const [line, setLine] = useState<string[]>([]);
  /** Puzzles solved in a row on this page without a hint or a second try. */
  const [streak, setStreak] = useState(0);
  /** What happens to the puzzle's schedule, said once it ends. */
  const [schedule, setSchedule] = useState<string | null>(null);
  const [ratingChange, setRatingChange] = useState<{ before: Rating; after: Rating } | null>(null);
  const rating = useLiveQuery(loadPuzzleRating, []);
  const counts = useReport(heavy.themes, 'Puzzle themes');
  const roomBeside = useRoomBesideBoard();
  const started = useRef(0);
  /**
   * Goes up with every puzzle that comes on the board. The engine and the database answer
   * later, and an answer about a puzzle that is gone must not touch the new one (D-440).
   */
  const turn = useRef(0);
  /** The turn whose result is saved: each puzzle on the board counts once. */
  const saved = useRef(-1);

  // Leaving the page ends the session: send the results now instead of after the delay.
  useEffect(() => () => flushSync(), []);

  /** The puzzle at this place in the queue, with its engine line once it has one. */
  const at = (q: QueuedPuzzle[] | null, i: number): Puzzle | undefined =>
    q?.[i] && (prepared.get(q[i].id) ?? q[i].build());
  const puzzle = at(queue, index);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      // Which puzzles are deja vu: the answer of last time will do, so nothing waits for it.
      // Only a set of deja vu puzzles needs the newest one (D-470).
      const repeated = new Set(await (filter.dejaVu ? heavy.repeated() : lastRepeated()));
      return loadPuzzleQueue(order, filter, {
        first,
        repeated,
        ...(session && session !== 'daily' && { limit: sessionLength(session) }),
        worstFirst: session === 'blunders',
      });
    };
    void load().then((q) => {
      if (cancelled) return;
      turn.current++;
      setResults([]);
      setEnded(false);
      setQueue(q);
      setIndex(0);
      setStatus('solving');
      setStep(q[0] ? firstStep(q[0].build()) : null);
      setMoveNo(1);
      setPlayed(null);
      setLastMove(null);
      setLine([]);
      setWrong(0);
      setRefused(null);
      setShown(null);
      stopWalk();
      setHint(null);
      setHelped(false);
      setStreak(0);
      setRatingChange(null);
      started.current = Date.now();
    });
    return () => {
      cancelled = true;
    };
  }, [order, filter, session, first, stopWalk]);

  // A puzzle without its engine line gets one before it starts (preparePuzzle), so it is
  // as long as its idea. The next puzzle is prepared while this one is being solved.
  const upcoming = at(queue, index + 1);
  useEffect(() => {
    let cancelled = false;
    const swap = (ready: Puzzle) =>
      !cancelled && setPrepared((all) => new Map(all).set(ready.id, ready));
    void (async () => {
      if (puzzle && !puzzle.line.length) {
        const ready = await preparePuzzle(puzzle);
        if (cancelled) return;
        setStep(firstStep(ready));
        started.current = Date.now();
        swap(ready);
      } else if (upcoming && !upcoming.line.length) swap(await preparePuzzle(upcoming));
    })();
    return () => {
      cancelled = true;
    };
  }, [puzzle, upcoming]);

  useEffect(() => {
    if (!puzzle?.line.length) return;
    let cancelled = false;
    let timer = 0;
    void db.games.get(puzzle.gameId).then((g) => {
      if (cancelled) return;
      setGameUrl(g?.url ?? null);
      const move = g ? openingMove(g.pgn, puzzle) : null;
      setIntro({ id: puzzle.id, move, playing: move !== null });
      // Show the position before the opponent's move for a moment, then play it.
      if (move)
        timer = window.setTimeout(
          () => !cancelled && setIntro({ id: puzzle.id, move, playing: false }),
          INTRO_MS,
        );
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [puzzle]);

  const finish = useCallback(
    async (p: Puzzle, solved: boolean, usedHelp: boolean, movesDone: number) => {
      const mine = turn.current;
      if (saved.current === mine) return;
      saved.current = mine;
      const seconds = Math.round((Date.now() - started.current) / 1000);
      let result: Awaited<ReturnType<typeof recordAttempt>> | null = null;
      try {
        result = await recordAttempt(p, solved, seconds, usedHelp, movesDone);
      } catch (err) {
        reportError(err, 'Saving a puzzle');
      }
      if (turn.current !== mine) return;
      // A full disk must not leave the page waiting: the answer still shows.
      if (!result) setEngineError("This try couldn't be saved, so it doesn't count.");
      setXp(result?.xp ?? null);
      setRatingChange(result?.rating ?? null);
      setSchedule(result && describeSchedule(result.review, result.early));
      setStatus(solved ? 'solved' : 'failed');
      setStreak((n) => (solved && !usedHelp ? n + 1 : 0));
      if (session && result) {
        const m = await db.mistakes.get(p.id);
        setResults((r) => [
          ...r,
          {
            puzzleId: p.id,
            solved,
            seconds,
            kind: p.kind,
            motifs: m?.motifs ?? [],
            phase: m?.phase ?? 'middlegame',
          },
        ]);
      }
    },
    [session],
  );

  const onMove = useCallback(
    async (uci: string) => {
      if (!puzzle || !step || status !== 'solving' || saved.current === turn.current) return;
      const mine = turn.current;
      const gone = () => turn.current !== mine;
      setPlayed(uci);
      setLastMove(uci);
      setStatus('checking');
      setEngineError(null);
      let next: Awaited<ReturnType<typeof nextStep>>;
      const usedHelp = wrong > 0 || helped;
      try {
        const verdict = await judgeMove(step, uci);
        if (gone()) return;
        if (!verdict.correct) {
          setRefused({ san: sanOf(step.fen, uci), ...verdict });
          if (verdict.close || wrong === 0) {
            // Put the piece back and say so. Only a wrong move uses up the one more chance.
            if (!verdict.close) setWrong(1);
            setPlayed(null);
            setLastMove(null);
            setStatus('solving');
            return;
          }
          return finish(puzzle, false, true, moveNo - 1);
        }
        setRefused(null);
        setLine((l) => [...l, uci]);
        if (moveNo >= puzzle.moves) return finish(puzzle, true, usedHelp, moveNo);
        setStatus('replying');
        [next] = await Promise.all([
          nextStep(step, uci, moveNo, puzzle.moves),
          new Promise((resolve) => setTimeout(resolve, REPLY_MS)),
        ]);
        if (gone()) return;
      } catch (err) {
        // The engine broke (it is replaced on the next try). Let the player move again.
        reportError(err, 'Judging a puzzle move');
        if (gone()) return;
        setEngineError("The engine couldn't check that move. Try it again.");
        setPlayed(null);
        setLastMove(null);
        setLine((l) => l.slice(0, (moveNo - 1) * 2));
        setStatus('solving');
        return;
      }
      // No reply possible (the game ended): the line is complete.
      if (!next) return finish(puzzle, true, usedHelp, moveNo);
      setHint(null);
      const reply = next.reply;
      setLine((l) => [...l, reply]);
      setStep(next.next);
      setMoveNo(moveNo + 1);
      setPlayed(null);
      setLastMove(next.reply);
      setStatus('solving');
    },
    [puzzle, step, status, moveNo, finish, wrong, helped],
  );

  // Keyboard: N or Enter for the next puzzle once this one is over (Nielsen heuristic 7).
  useEffect(() => {
    if (status !== 'solved' && status !== 'failed') return;
    const onKey = (e: KeyboardEvent) => {
      // Enter on a button or link (a move of the explanation) presses that instead.
      const onControl = e.target instanceof Element && e.target.closest('button, a, select');
      // Typing a move of the line, or a letter to pick a theme, must not skip the puzzle.
      if (e.target instanceof Element && e.target.closest('.move-input, select')) return;
      if (e.key === 'n' || e.key === 'N' || (e.key === 'Enter' && !onControl)) nextPuzzle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function nextPuzzle() {
    const p = at(queue, index + 1);
    turn.current++;
    setEngineError(null);
    if (session && !p) setEnded(true);
    setIndex(index + 1);
    setStatus('solving');
    setStep(p ? firstStep(p) : null);
    setMoveNo(1);
    setPlayed(null);
    setLastMove(null);
    setLine([]);
    setWrong(0);
    setRefused(null);
    setShown(null);
    walk.stop();
    setHint(null);
    setHelped(false);
    setRatingChange(null);
    started.current = Date.now();
  }

  const auto = useAutoNext(status === 'solved' ? (puzzle?.id ?? null) : null, nextPuzzle);

  /**
   * What the board shows: the current step, or after a correct (or being checked) move,
   * the position after it. After a wrong move we stay on the step and draw the best move.
   */
  function boardFen(s: LineStep): string {
    if (walk.fen) return walk.fen;
    if (shown) return shown.fen;
    if (status === 'failed' || status === 'solving' || !played) return s.fen;
    return play(s.fen, played).fen();
  }

  if (!queue) return <p className="muted">Loading puzzles...</p>;

  const side = puzzle && (puzzle.fen.split(' ')[1] === 'b' ? 'black' : 'white');
  const ready = intro !== null && intro.id === puzzle?.id;
  const introPlaying = ready && intro.playing;

  const canMove = status === 'solving' && !introPlaying;
  const top = (
    <div className="puzzle-top">
      <h1>Puzzles</h1>
      {sessionDef ? (
        <p className="card" data-testid="session-banner">
          <strong>{sessionDef.title}.</strong> {sessionDef.description}
          {focus && session === 'focus' && ` Practicing ${describeFilter(filter)}.`}{' '}
          {!ended && (
            <button type="button" className="nav-link" onClick={() => setEnded(true)}>
              End session
            </button>
          )}
        </p>
      ) : focus ? (
        <p className="card">
          Practicing {describeFilter(filter)}: {queue.length}{' '}
          {queue.length === 1 ? 'puzzle' : 'puzzles'}.{' '}
          <button type="button" className="nav-link" onClick={onClearFilter}>
            Back to all puzzles
          </button>
        </p>
      ) : null}

      {!(session && (ended || !queue.length)) && (
        <div className="row puzzle-bar">
          <button
            type="button"
            className="secondary small-button filters-toggle"
            aria-expanded={filtersOpen}
            aria-controls="puzzle-filters"
            onClick={() => setFiltersOpen((o) => !o)}
          >
            {filtersOpen ? 'Hide filters' : 'Filters'}
          </button>
          <div
            id="puzzle-filters"
            className={filtersOpen ? 'row puzzle-filters open' : 'row puzzle-filters'}
          >
            {!session && (
              <label>
                Theme
                <select
                  data-testid="theme-picker"
                  value={filter.theme ?? ''}
                  onChange={(e) =>
                    go(
                      'puzzles',
                      filterToParams({
                        ...filter,
                        theme: (e.target.value || undefined) as PuzzleTheme | undefined,
                      }),
                    )
                  }
                >
                  <option value="">All themes</option>
                  {PUZZLE_THEMES.filter((t) => counts?.get(t) || filter.theme === t).map((t) => (
                    <option key={t} value={t}>
                      {THEME_LABEL[t]} ({counts?.get(t) ?? 0})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Order
              <select value={order} onChange={(e) => setOrder(e.target.value as PuzzleOrder)}>
                <option value="shuffled">Shuffled</option>
                <option value="grouped">Grouped by game</option>
              </select>
            </label>
          </div>
          <span className="muted">
            {queue.length ? `Puzzle ${Math.min(index + 1, queue.length)} of ${queue.length}` : ''}
          </span>
          {rating && <RatingChip rating={rating} />}
        </div>
      )}
    </div>
  );
  const sessions = !sessionDef && !focus ? <SessionPicker /> : null;

  if (session && (ended || !queue.length))
    return (
      <section className="page-column">
        {top}
        <SessionEnd session={session} summary={summary} filter={filter} />
      </section>
    );
  if (!puzzle || !step)
    return (
      <section className="page-column">
        {top}
        <div className="card">
          <p>{focus ? 'That was the last one.' : 'No puzzles due right now.'}</p>
          <p className="muted">
            Puzzles come from mistakes in your analyzed games. Solved puzzles come back after 1 day,
            3 days, then longer, and retire after 4 reviews solved in a row.
          </p>
          <LichessMore filter={filter} />
          <button type="button" className="secondary" onClick={() => go('overview')}>
            What should I do next?
          </button>
        </div>

        {sessions}
      </section>
    );

  const over = status === 'solved' || status === 'failed';
  /** The line on the board, or the engine's: a piece moved after the puzzle goes on with it. */
  const lines: WalkLine[] = over
    ? [{ start: puzzle.fen, steps: shown?.steps ?? lineSteps(puzzle.fen, puzzle.line) }]
    : [];
  const follow = (uci: string) => {
    const here = lineHere(lines, boardFen(step), uci);
    if (!here) return;
    setShown(null);
    walk.begin(here.line, here.done, uci);
  };
  const canFollow = over && !walk.active && lineHere(lines, boardFen(step)) !== null;
  const movesDone = Math.ceil(line.length / 2);
  const prompt = (
    <div className="puzzle-prompt">
      <p>
        {/* Said only afterwards: "You missed a win" would tell what to look for (D-243). */}
        {over && <span className={`kind-${puzzle.kind}`}>{KIND_LABEL[puzzle.kind]}.</span>}
        {puzzle.dejaVu && (
          <span className="badge" title="You keep reaching this position or structure">
            Deja vu
          </span>
        )}
        {puzzle.tried && (
          <span className="badge" title="You tried this one before. It is back so it sticks.">
            Review
          </span>
        )}
      </p>
      <p>
        Find the best move for {side === 'black' ? 'Black' : 'White'}.
        {puzzle.moves > 1 && (
          <span className="muted">
            {' '}
            Move {moveNo} of {puzzle.moves}.
          </span>
        )}
      </p>
      {puzzle.moves > 1 && <LineSteps done={movesDone} total={puzzle.moves} />}
    </div>
  );
  return (
    <section
      className="puzzle"
      data-testid="puzzle"
      data-fen={step.fen}
      data-best={step.bestUci}
      data-status={introPlaying ? 'intro' : status}
    >
      <BoardStage
        top={
          <>
            {top}
            {!roomBeside && prompt}
          </>
        }
        board={
          ready ? (
            <Board
              key={puzzle.id}
              size="large"
              moveInput={false}
              fen={introPlaying ? intro.move!.fenBefore : boardFen(step)}
              orientation={side!}
              onMove={canMove ? onMove : canFollow ? follow : walk.onMove}
              celebrate={status === 'solved'}
              badge={
                (status === 'replying' || status === 'solved') && played && !shown && !walk.active
                  ? { square: played.slice(2, 4), text: '✓', fill: RIGHT_FILL }
                  : null
              }
              arrow={walk.active ? walk.arrow : status === 'failed' && !shown ? step.bestUci : null}
              lastMove={
                walk.active
                  ? walk.lastMove
                  : shown
                    ? shown.uci
                    : status === 'failed' || introPlaying
                      ? null
                      : (lastMove ?? (moveNo === 1 ? (intro.move?.uci ?? null) : null))
              }
              hint={status === 'solving' ? hint : null}
              label={
                intro.move && moveNo === 1
                  ? `Puzzle position. Your opponent just played ${sanOf(intro.move.fenBefore, intro.move.uci)}.`
                  : undefined
              }
            />
          ) : (
            <div className="board-frame large fit board-placeholder" role="status">
              {!puzzle.line.length && <p className="muted">Getting the puzzle ready...</p>}
            </div>
          )
        }
        panelLabel="Puzzle"
        panel={
          <>
            {roomBeside && prompt}
            {engineError && <p className="error">{engineError}</p>}
            {status === 'solving' && refused && (
              <div data-testid="try-again" role="status">
                {refused.close ? (
                  <p className="result-draw">
                    {refused.san} is playable, but there is a better move. It doesn&apos;t count as
                    a miss, so keep looking.
                  </p>
                ) : (
                  <>
                    <p className="result-draw">Not {refused.san}. Try again: one more chance.</p>
                    <Reasons why={refused.why} />
                  </>
                )}
              </div>
            )}
            {status === 'checking' && <p className="muted">Checking your move...</p>}
            {status === 'replying' && (
              <p className="result-win" role="status">
                Right! Your opponent answers...
              </p>
            )}
            {status === 'solved' && (
              <Solved
                puzzle={puzzle}
                moves={line}
                previous={intro?.move ?? null}
                usedHelp={wrong > 0 || helped}
                streak={streak}
                xp={xp}
                note={
                  played && played !== step.bestUci
                    ? `${sanOf(step.fen, played)} is just about as good. Stockfish's first choice was ${sanOf(step.fen, step.bestUci)}.`
                    : null
                }
              />
            )}
            {status === 'failed' && xp !== null && (
              <p className="xp-gain" data-testid="xp-gain">
                +{xp} XP
              </p>
            )}
            {status === 'failed' && (
              <>
                <p className="result-loss" data-testid="puzzle-failed">
                  Puzzle failed. The solution was {sanOf(step.fen, step.bestUci)}: the arrow shows
                  it.
                </p>
                {/* The game move is explained in full below. */}
                {refused && !refused.inGame && (
                  <Reasons why={[`You tried ${refused.san}.`, ...refused.why]} />
                )}
              </>
            )}
            {over && schedule && (
              <p className="muted small" data-testid="schedule">
                {schedule}
              </p>
            )}
            {over && (
              <p>
                <button type="button" onClick={nextPuzzle}>
                  Next puzzle
                </button>{' '}
                <span className="muted small">or press N</span>
              </p>
            )}
            {over && <AutoNextNote auto={auto} solved={status === 'solved'} />}
            {over && (
              <>
                {walk.active ? (
                  <LinePanel walk={walk} back="Back to the explanation" />
                ) : (
                  <PuzzleExplanation
                    key={puzzle.id}
                    puzzleId={puzzle.id}
                    shown={shown}
                    onShow={setShown}
                    onPlay={(steps) => {
                      setShown(null);
                      walk.begin({ start: puzzle.fen, steps });
                    }}
                  />
                )}
                <PuzzleFacts puzzle={puzzle} change={ratingChange} />
              </>
            )}
            {status === 'solving' && (
              <div className="row">
                <button
                  type="button"
                  className="secondary"
                  data-testid="hint"
                  disabled={hint !== null}
                  onClick={() => {
                    setHint(step.bestUci.slice(0, 2));
                    setHelped(true);
                  }}
                  title="Rings the piece to move. A solve with a hint counts as half."
                >
                  {hint ? 'Move the ringed piece' : 'Hint'}
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => void finish(puzzle, false, true, moveNo - 1)}
                  title="Counts as a miss, so the puzzle comes back tomorrow"
                >
                  Show the answer
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    // Saved first: a reload right after the next puzzle shows must not lose it.
                    void skipPuzzle(puzzle.id)
                      .catch((err: unknown) => reportError(err, 'Skipping a puzzle'))
                      .then(nextPuzzle);
                  }}
                  title="Not counted; it won't come up again today"
                >
                  Skip
                </button>
              </div>
            )}
            {gameUrl && (
              <p>
                <a href={gameUrl} target="_blank" rel="noreferrer">
                  Open the game on Chess.com
                </a>
              </p>
            )}

            {canMove && <MoveInput fen={step.fen} onMove={(uci) => void onMove(uci)} />}
          </>
        }
        side={sessions}
      />
    </section>
  );
}

/** The success moment (D-171): what the player did, against what happened in the game. */
function Solved({
  puzzle,
  moves,
  previous,
  usedHelp,
  streak,
  xp,
  note,
}: {
  puzzle: Puzzle;
  moves: string[];
  previous: { fenBefore: string; uci: string } | null;
  usedHelp: boolean;
  streak: number;
  xp: number | null;
  note: string | null;
}) {
  const praise = praiseFor({
    fen: puzzle.fen,
    moves,
    line: puzzle.line,
    playedUci: puzzle.playedUci,
    winBefore: puzzle.bestWin,
    winAfter: puzzle.gameWin,
    usedHelp,
    previous: previous && {
      uci: previous.uci,
      captured: capturedBy(previous.fenBefore, previous.uci),
    },
  });
  return (
    <div
      className={usedHelp ? 'solved-card helped' : 'solved-card'}
      data-testid="puzzle-solved"
      role="status"
    >
      <h2>
        <span aria-hidden="true">✓</span> {praise.title}
      </h2>
      <p>
        <strong>{praise.did}</strong> {praise.versusGame}
      </p>
      {note && (
        <p className="muted small" data-testid="also-good">
          {note}
        </p>
      )}
      <p className="solved-gains">
        {xp !== null && (
          <span className="xp-gain" data-testid="xp-gain">
            +{xp} XP
          </span>
        )}
        {streak > 1 && <span className="badge">{streak} in a row</span>}
      </p>
    </div>
  );
}

/** When the puzzle comes back, in one sentence. */
function describeSchedule(r: ReviewState, early: boolean): string {
  const when = dueIn(r.dueAt);
  if (r.retired)
    return early
      ? 'Extra practice: this one is already retired.'
      : `Solved ${r.successStreak} reviews in a row, so this one is retired.`;
  if (early) return `Extra practice: its next review is still due ${when}.`;
  if (r.intervalDays) return `It comes back ${when}.`;
  return 'You will see it again tomorrow.';
}

/** "Puzzle rating 1534", with a question mark while it is still provisional (like Lichess). */
function RatingChip({ rating }: { rating: Rating }) {
  const provisional = rating.rd > PROVISIONAL_RD;
  return (
    <span
      className="chip"
      data-testid="puzzle-rating"
      title={
        (provisional ? 'Provisional: it settles after about 15 puzzles. ' : '') +
        'Only your first try at a puzzle counts. It is measured against estimated puzzle ' +
        'difficulties on the scale of your game rating, so it is not comparable with ' +
        'Lichess or Chess.com puzzle ratings.'
      }
    >
      Puzzle rating {Math.round(rating.rating)}
      {provisional ? '?' : ''}
    </span>
  );
}

/** After a puzzle: its rating, your rating change, and its themes. */
function PuzzleFacts({
  puzzle,
  change,
}: {
  puzzle: Puzzle;
  change: { before: Rating; after: Rating } | null;
}) {
  const diff = change ? Math.round(change.after.rating) - Math.round(change.before.rating) : null;
  return (
    <div className="puzzle-facts" data-testid="puzzle-facts">
      <p className="small">
        <span title="Estimated from your rating in that game and the puzzle's length and themes, not from other players' attempts.">
          Estimated difficulty {puzzle.rating}.
        </span>{' '}
        {diff === null ? (
          <span className="muted">Not rated: you have tried this one before.</span>
        ) : (
          <span className={diff >= 0 ? 'result-win' : 'result-loss'} data-testid="rating-change">
            Your rating {diff >= 0 ? '+' : ''}
            {diff} ({Math.round(change!.after.rating)})
          </span>
        )}
      </p>
      <p className="theme-tags">
        {puzzle.themes.map((t) => (
          <button
            type="button"
            key={t}
            className="badge theme-tag"
            title="More puzzles with this theme"
            onClick={() => go('puzzles', filterToParams({ theme: t }))}
          >
            {THEME_LABEL[t]}
          </button>
        ))}
      </p>
    </div>
  );
}
