import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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
  asksForRepeated,
  isClearPuzzle,
  isEmptyFilter,
  lineSteps,
  praiseFor,
  sessionLength,
  SESSIONS,
  summarizeSession,
  type Game,
  type MistakeFilter,
  type Puzzle,
  type SessionId,
  type SessionResult,
} from '@movetrace/core';
import { Board, MoveInput } from '../components/Board';
import { BoardPlaceholder, BoardStage, useRoomBesideBoard } from '../components/BoardStage';
import { LineButtons, LineMoves, LineStatus } from '../components/LinePanel';
import { useLineWalk } from '../components/useLineWalk';
import { lineHere, type WalkLine } from '../line-walk';
import { PuzzleExplanation, type ShownMove } from '../components/PuzzleExplanation';
import {
  NextButton,
  PuzzleCount,
  PuzzleOrigin,
  PuzzleStatus,
  Reasons,
  RIGHT_FILL,
  sanOf,
  SolveButtons,
  useRefusedMove,
} from '../components/puzzle-parts';
import { LichessMore } from '../components/LichessMore';
import { Loading } from '../components/Slow';
import { SessionEnd, SessionPicker } from '../components/TrainingSessions';
import { useAutoNext } from '../components/useAutoNext';
import { NothingYet } from '../components/NothingYet';
import { dueIn } from '../dates';
import { db } from '../db';
import { needsEngine, preparePuzzle } from '../explain';
import { heavy } from '../heavy';
import { chessComLink } from '../links';
import { go, hrefFor } from '../nav';
import { loadPuzzleQueue, nextReview, type PuzzleOrder, type QueuedPuzzle } from '../puzzle-queue';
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

/** The daily queue is empty: every puzzle is done for now, or there are none at all yet. */
function NothingDue({ choices }: { choices: ReactNode }) {
  const next = useLiveQuery(nextReview, []);
  if (!next) return null;
  if (!next.puzzles)
    return (
      <NothingYet>
        Your puzzles are made from the mistakes in your own games. Until you have some, you can
        solve <a href={hrefFor('puzzles', { lichess: 'auto' })}>puzzles from Lichess</a>.
      </NothingYet>
    );
  return (
    <>
      <div className="panel nothing-yet" data-testid="all-done">
        <p>
          <strong>All done for now.</strong>{' '}
          {next.dueAt === null
            ? 'You know every puzzle, so none comes back.'
            : `The next puzzle comes back ${dueIn(next.dueAt)}.`}
        </p>
        <p className="muted">
          A solved puzzle comes back after 1 day, then 3 days, then longer, until you solved it in 4
          reviews in a row.
        </p>
        <button type="button" onClick={() => go('puzzles', { lichess: 'auto' })}>
          Practice with Lichess puzzles
        </button>
      </div>
      {choices}
    </>
  );
}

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
  /** The game the puzzle is from. */
  const [game, setGame] = useState<Game | null>(null);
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
  const [xp, setXp] = useState<number | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);
  /** The last move was typed: then the box has the cursor on the next puzzle too. */
  const [typing, setTyping] = useState(false);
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
  /** The wrong move on the board, for the moment before the piece goes back. */
  const { board: refusedBoard, show: showRefused, clear: clearRefused } = useRefusedMove();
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

  /** Puts a puzzle on the board, with nothing left of the one before. */
  const start = useCallback(
    (p: Puzzle | undefined) => {
      turn.current++;
      setStatus('solving');
      setStep(p ? firstStep(p) : null);
      setMoveNo(1);
      setPlayed(null);
      setLastMove(null);
      setLine([]);
      setWrong(0);
      setRefused(null);
      clearRefused();
      setShown(null);
      stopWalk();
      setHint(null);
      setHelped(false);
      setRatingChange(null);
      setEngineError(null);
      started.current = Date.now();
    },
    [clearRefused, stopWalk],
  );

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
    load().then(
      (q) => {
        if (cancelled) return;
        setResults([]);
        setEnded(false);
        setStreak(0);
        setQueue(q);
        setIndex(0);
        start(q[0]?.build());
      },
      // Shown by the page around this one, which offers to reload.
      (err: unknown) =>
        !cancelled &&
        setQueue(() => {
          throw err;
        }),
    );
    return () => {
      cancelled = true;
    };
  }, [order, filter, session, first, start]);

  // A puzzle without its engine line gets one before it starts (preparePuzzle), so it is
  // as long as its idea. The next puzzle is prepared while this one is being solved. One that
  // turns out to have too many right answers leaves the queue (D-550), unless it is the last.
  const upcoming = at(queue, index + 1);
  useEffect(() => {
    let cancelled = false;
    const open = (p: Puzzle | undefined) => p && needsEngine(p) && !prepared.has(p.id);
    void (async () => {
      const p = open(puzzle) ? puzzle : open(upcoming) ? upcoming : undefined;
      if (!p) return;
      const ready = await preparePuzzle(p);
      if (cancelled) return;
      if (!isClearPuzzle(ready) && !asksForRepeated(filter) && queue!.length > 1) {
        const rest = queue!.filter((q) => q.id !== p.id);
        setQueue(rest);
        if (p === puzzle) start(rest[index]?.build());
        return;
      }
      setPrepared((all) => new Map(all).set(ready.id, ready));
      if (p !== puzzle) return;
      setStep(firstStep(ready));
      started.current = Date.now();
    })();
    return () => {
      cancelled = true;
    };
  }, [puzzle, upcoming, prepared, queue, index, start, filter]);

  /** The puzzle on the board still waits for the engine. */
  const preparing = !!puzzle && needsEngine(puzzle) && !prepared.has(puzzle.id);

  useEffect(() => {
    if (!puzzle || preparing) return;
    let cancelled = false;
    let timer = 0;
    void db.games.get(puzzle.gameId).then((g) => {
      if (cancelled) return;
      setGame(g ?? null);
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
  }, [puzzle, preparing]);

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
      clearRefused();
      setStatus('checking');
      setEngineError(null);
      let next: Awaited<ReturnType<typeof nextStep>>;
      const usedHelp = wrong > 0 || helped;
      try {
        const verdict = await judgeMove(step, uci);
        if (gone()) return;
        if (!verdict.correct) {
          setRefused({ san: sanOf(step.fen, uci), ...verdict });
          showRefused(step.fen, uci, verdict.close);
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
    [puzzle, step, status, moveNo, finish, wrong, helped, showRefused, clearRefused],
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
    if (session && !p) setEnded(true);
    setIndex(index + 1);
    start(p);
  }

  const auto = useAutoNext(status === 'solved' ? (puzzle?.id ?? null) : null, nextPuzzle);

  /**
   * What the board shows: the current step, or after a correct (or being checked) move,
   * the position after it. After a wrong move we stay on the step and draw the best move.
   */
  function boardFen(s: LineStep): string {
    if (walk.fen) return walk.fen;
    if (shown) return shown.steps[shown.index]!.fen;
    if (status === 'failed' || status === 'solving' || !played) return s.fen;
    return play(s.fen, played).fen();
  }

  const title = roomBeside ? (
    <div className="stage-title title-row">
      <h1>Puzzles</h1>
      {rating && <RatingText rating={rating} />}
    </div>
  ) : (
    <h1 className="sr-only">Puzzles</h1>
  );
  if (!queue)
    return (
      <section className="puzzle">
        <BoardStage
          top={
            <>
              {title}
              {!roomBeside && <div className="board-status" />}
            </>
          }
          board={<BoardPlaceholder />}
          panelLabel="Puzzle"
          panel={<Loading what="Puzzles" />}
        />
      </section>
    );

  const side = puzzle?.fen.split(' ')[1] === 'b' ? 'black' : 'white';
  const ready = intro !== null && intro.id === puzzle?.id;
  const introPlaying = ready && intro.playing;

  /** What is being practiced, when it is not simply every puzzle, and the way out. */
  const set = sessionDef ? (
    <div className="puzzle-set" data-testid="session-banner">
      <p>
        <strong>{sessionDef.title}</strong>
        {focus && session === 'focus' ? (
          <span className="muted"> Practicing {describeFilter(filter)}.</span>
        ) : (
          roomBeside && <span className="muted"> {sessionDef.description}</span>
        )}
      </p>
      {!ended && (
        <button type="button" className="nav-link" onClick={() => setEnded(true)}>
          End session
        </button>
      )}
    </div>
  ) : focus ? (
    <div className="puzzle-set">
      <p>
        Practicing {describeFilter(filter)}: {queue.length}{' '}
        {queue.length === 1 ? 'puzzle' : 'puzzles'}.
      </p>
      <button type="button" className="nav-link" onClick={onClearFilter}>
        Back to all puzzles
      </button>
    </div>
  ) : null;
  const choices = !session && (
    <>
      <div className="puzzle-filters">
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
        <label>
          Order
          <select value={order} onChange={(e) => setOrder(e.target.value as PuzzleOrder)}>
            <option value="shuffled">Shuffled</option>
            <option value="grouped">Grouped by game</option>
          </select>
        </label>
      </div>
      {!focus && <SessionPicker />}
    </>
  );

  if (session && (ended || !queue.length))
    return (
      <section className="page-column">
        <h1>Puzzles</h1>
        <SessionEnd
          session={session}
          summary={summary}
          empty={!ended && summary.attempted === 0}
          filter={filter}
        />
      </section>
    );
  if (!puzzle || !step)
    return (
      <section className="page-column">
        <h1>Puzzles</h1>
        {set}
        {queue.length || focus ? (
          <>
            <div className="panel">
              <p>
                {queue.length
                  ? 'That was the last one. Solved puzzles come back after 1 day, 3 days, then longer.'
                  : 'No puzzle fits this choice.'}
              </p>
              <LichessMore filter={filter} />
              <button type="button" className="secondary" onClick={() => go('overview')}>
                What should I do next?
              </button>
            </div>
            {choices}
          </>
        ) : (
          <NothingDue choices={choices} />
        )}
      </section>
    );

  const over = status === 'solved' || status === 'failed';
  const usedHelp = wrong > 0 || helped;
  const canMove = status === 'solving' && !introPlaying;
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
  const praise =
    status === 'solved'
      ? praiseFor({
          fen: puzzle.fen,
          moves: line,
          line: puzzle.line,
          playedUci: puzzle.playedUci,
          usedHelp,
          previous: intro?.move && {
            uci: intro.move.uci,
            captured: capturedBy(intro.move.fenBefore, intro.move.uci),
          },
        })
      : null;

  const puzzleStatus = walk.active ? (
    <LineStatus walk={walk} />
  ) : (
    <PuzzleStatus
      side={side}
      phase={status}
      answer={sanOf(step.fen, step.bestUci)}
      praise={praise}
      goodMoves={moveNo === 1 ? puzzle.goodMoves : undefined}
      helped={usedHelp}
      refused={refused}
      hinted={hint !== null}
    >
      <PuzzleCount no={index + 1} of={queue.length} move={moveNo} moves={puzzle.moves} />
    </PuzzleStatus>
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
            {title}
            {set}
            {!roomBeside && puzzleStatus}
          </>
        }
        board={
          ready ? (
            <Board
              key={puzzle.id}
              size="large"
              moveInput={false}
              fen={introPlaying ? intro.move!.fenBefore : (refusedBoard?.fen ?? boardFen(step))}
              orientation={side}
              onMove={
                refusedBoard ? undefined : canMove ? onMove : canFollow ? follow : walk.onMove
              }
              celebrate={status === 'solved'}
              badge={
                refusedBoard?.badge ??
                walk.badge ??
                ((status === 'replying' || status === 'solved') && played && !shown && !walk.active
                  ? { square: played.slice(2, 4), text: '✓', fill: RIGHT_FILL }
                  : null)
              }
              arrow={
                walk.active
                  ? walk.arrow
                  : status === 'failed' && !shown && !refusedBoard
                    ? step.bestUci
                    : null
              }
              lastMove={
                refusedBoard
                  ? refusedBoard.lastMove
                  : walk.active
                    ? walk.lastMove
                    : shown
                      ? shown.steps[shown.index]!.uci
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
            <BoardPlaceholder>
              {preparing && <p className="muted">Getting the puzzle ready...</p>}
            </BoardPlaceholder>
          )
        }
        actions={
          walk.active ? (
            <LineButtons walk={walk} />
          ) : over ? (
            <NextButton auto={auto} onNext={nextPuzzle}>
              {session && index + 1 >= queue.length ? 'Finish the session' : 'Next puzzle'}
            </NextButton>
          ) : (
            <SolveButtons
              hinted={hint !== null}
              busy={status !== 'solving'}
              onHint={() => {
                setHint(step.bestUci.slice(0, 2));
                setHelped(true);
              }}
              onAnswer={() => {
                // What was wrong with the last try has been read by now.
                setRefused(null);
                void finish(puzzle, false, true, moveNo - 1);
              }}
              onSkip={() => {
                // Saved first: a reload right after the next puzzle shows must not lose it.
                void skipPuzzle(puzzle.id)
                  .catch((err: unknown) => reportError(err, 'Skipping a puzzle'))
                  .then(nextPuzzle);
              }}
            />
          )
        }
        panelLabel="Puzzle"
        panel={
          <>
            {roomBeside && puzzleStatus}
            {engineError && (
              <p className="error" role="alert">
                {engineError}
              </p>
            )}
            {!over && (
              <>
                {(puzzle.dejaVu || puzzle.tried) && (
                  <p className="muted small">
                    {puzzle.dejaVu && 'Deja vu: you keep getting positions like this one. '}
                    {puzzle.tried && 'You tried this one before. It is back so it sticks.'}
                  </p>
                )}
                {refused && <Reasons why={refused.why} />}
                {/* Always there, so the cursor stays in it from one move to the next. */}
                <MoveInput
                  fen={step.fen}
                  autoFocus={typing}
                  onMove={(uci) => {
                    setTyping(true);
                    void onMove(uci);
                  }}
                />
                {game?.id === puzzle.gameId && <PuzzleOrigin puzzle={puzzle} game={game} />}
              </>
            )}
            {over && (
              <>
                {!walk.active && (
                  <>
                    <Gains xp={xp} change={ratingChange} streak={streak} />
                    {/* The game move is explained in full below. */}
                    {status === 'failed' && refused && !refused.inGame && (
                      <Reasons why={[`You tried ${refused.san}.`, ...refused.why]} />
                    )}
                    {praise && played && played !== step.bestUci && (
                      <p data-testid="also-good">
                        {sanOf(step.fen, played)} is just about as good. Stockfish&apos;s first
                        choice was {sanOf(step.fen, step.bestUci)}.
                      </p>
                    )}
                    <p>
                      {praise?.versusGame}{' '}
                      {schedule && <span data-testid="schedule">{schedule}</span>}
                    </p>
                  </>
                )}
                {walk.active ? (
                  <LineMoves walk={walk} />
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
                    gameUrl={chessComLink(game)}
                  />
                )}
                {!walk.active && <PuzzleFacts puzzle={puzzle} rated={ratingChange !== null} />}
              </>
            )}
          </>
        }
        side={
          <>
            {!roomBeside && rating && <RatingText rating={rating} />}
            {choices}
          </>
        }
      />
    </section>
  );
}

/** What this try was worth. */
function Gains({
  xp,
  change,
  streak,
}: {
  xp: number | null;
  change: { before: Rating; after: Rating } | null;
  streak: number;
}) {
  const diff = change ? Math.round(change.after.rating) - Math.round(change.before.rating) : 0;
  return (
    <p className="gains">
      {xp !== null && (
        <span className="xp-gain" data-testid="xp-gain">
          +{xp} XP
        </span>
      )}
      {change && (
        <span data-testid="rating-change">
          Rating {Math.round(change.after.rating)}{' '}
          <span className={diff >= 0 ? 'result-win' : 'result-loss'}>
            {diff >= 0 ? `+${diff}` : `−${-diff}`}
          </span>
        </span>
      )}
      {streak > 1 && <span>{streak} in a row</span>}
    </p>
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
function RatingText({ rating }: { rating: Rating }) {
  const provisional = rating.rd > PROVISIONAL_RD;
  return (
    <p
      data-testid="puzzle-rating"
      title={
        (provisional ? 'Provisional: it settles after about 15 puzzles. ' : '') +
        'Only your first try at a puzzle counts. It is measured against estimated puzzle ' +
        'difficulties on the scale of your game rating, so it is not comparable with ' +
        'Lichess or Chess.com puzzle ratings.'
      }
    >
      Puzzle rating <strong>{Math.round(rating.rating)}</strong>
      {provisional ? '?' : ''}
    </p>
  );
}

/** After a puzzle: how hard it was, and its themes. */
function PuzzleFacts({ puzzle, rated }: { puzzle: Puzzle; rated: boolean }) {
  return (
    <div className="puzzle-facts small" data-testid="puzzle-facts">
      <p>More like this:</p>
      <ul>
        {puzzle.themes.map((t) => (
          <li key={t}>
            <a href={hrefFor('puzzles', filterToParams({ theme: t }))}>{THEME_LABEL[t]}</a>
          </li>
        ))}
      </ul>
      <p className="muted">
        <span title="Estimated from your rating in that game and the puzzle's length and themes, not from other players' attempts.">
          Estimated difficulty {puzzle.rating}.
        </span>{' '}
        {!rated && 'Not rated: you have tried this one before.'}
      </p>
    </div>
  );
}
