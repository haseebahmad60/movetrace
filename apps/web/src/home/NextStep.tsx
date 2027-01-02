import {
  describeWaiting,
  FOCUS_LENGTH,
  MIN_PEER_GAMES,
  pliesFromPgn,
  WIN_BACK_MOVES,
  type Conversion,
  type Game,
} from '@movetrace/core';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type ReactNode } from 'react';
import { day } from '../ui/dates';
import { defaultPoolSize } from '../engine/settings';
import {
  BATCH,
  measuredSecondsPerGame,
  minutesLeft,
  startAnalysis,
  useAnalysisRun,
} from '../engine/run';
import { go, hrefFor } from '../ui/nav';
import type { StoredMistake } from '../data/db';
import { doneToday, isWeakness, planHref, type Plan } from './plan';
import { usePref } from '../settings/prefs';
import { AnalyzeOnly, gamesOfKind, ofKind } from '../games/AnalyzeOnly';
import { loadProgress } from '../progress/progress';
import { FetchGames, WhereGamesAre } from '../games/FetchGames';
import type { SlippedGame } from '../win/slipped-wins';
import type { HomeStart } from '../progress/stats';
import '../board/board-colors.css';
import type { HomePosition } from './HomeBoard';
import { loadable } from '../ui/loadable';
import { planPosition, planText } from './plan-text';
import { Trace } from '../ui/Trace';
import { adviceOf, useSteadyAdvice, type Advice } from './useSteadyAdvice';

/**
 * The board is a big part of the code, so the text and the button don't wait for it (D-068).
 * It is asked for right away, so it arrives together with the player's games. When that
 * fails, the board on the page asks again.
 */
const HomeBoard = loadable(() => import('./HomeBoard').then((m) => m.default), <EmptyBoard />);
HomeBoard.load().catch(() => undefined);

/** About how long one game takes on one engine: the Phase B benchmark, less 30% since D-524. */
const SECONDS_PER_GAME = 16;
/**
 * The first run is short: the newest 10 games, so the first puzzles show up within a
 * minute or two. Later runs take BATCH at a time.
 */
export const FIRST_BATCH = 10;

/** How many games the next run should take: FIRST_BATCH until that many are analyzed. */
export function nextBatch(analyzed: number): number {
  return analyzed < FIRST_BATCH ? FIRST_BATCH : BATCH;
}

/**
 * Minutes for this many games. It uses the speed measured on this computer in the last
 * run (see measuredSecondsPerGame), and the benchmark guess only before any run.
 */
export function estimateMinutes(games: number): number {
  const perGame = measuredSecondsPerGame() ?? SECONDS_PER_GAME / defaultPoolSize();
  return Math.max(1, Math.round((games * perGame) / 60));
}

/** What the board shows before there are games: the start of the Fried Liver Attack. */
const EXAMPLE_FEN = 'r1bqkb1r/ppp2ppp/2n2n2/3pp1N1/2B1P3/8/PPPP1PPP/RNBQK2R w KQkq - 0 5';

/** The squares, until the pieces are loaded. */
function EmptyBoard() {
  return <div className="empty-board board-swatch" data-board={usePref('boardColors')} />;
}

/**
 * The green top of the home page: one position, and beside it the one thing to do. On a
 * phone the board and the buttons come right under the title.
 */
function Felt({
  title,
  position,
  actions,
  more,
  children,
}: {
  title: string;
  position?: (HomePosition & { href?: string }) | null;
  actions?: ReactNode;
  /** Under the buttons: what can be read later. */
  more?: ReactNode;
  children: ReactNode;
}) {
  const picture = position && <HomeBoard {...position} />;
  return (
    <div className="felt">
      <div className={position ? 'felt-inner' : 'felt-inner no-board'} data-testid="next-step">
        <div className="felt-text">
          <h1>{title}</h1>
          <div className="felt-why">{children}</div>
          {actions && <div className="row felt-actions">{actions}</div>}
          {more && <div className="felt-more">{more}</div>}
        </div>
        {position && (
          <div className="felt-board">
            {position.href ? <a href={position.href}>{picture}</a> : picture}
          </div>
        )}
      </div>
    </div>
  );
}

/** The end of a game, for the board. */
function endOf(game: Game | undefined): HomePosition | null {
  if (!game) return null;
  try {
    const last = pliesFromPgn(game.pgn).at(-1);
    return last
      ? {
          fen: last.fenAfter,
          lastMove: last.uci,
          color: game.color,
          label: `The end of your game against ${game.opponent}.`,
        }
      : null;
  } catch {
    return null;
  }
}

/** Today's goal as a trace of dots. */
function Today() {
  const progress = useLiveQuery(() => loadProgress(), []);
  if (!progress) return <p className="felt-today" />;
  const { solved, goal } = progress.today;
  return (
    <p className="felt-today">
      <Trace done={solved} total={goal} />
      {solved >= goal
        ? `${solved} solved today, goal met`
        : `${solved} of ${goal} puzzles solved today`}
    </p>
  );
}

/** Starts the analysis of the newest games that wait for it. */
export function AnalyzeMore({ o, plan }: { o: HomeStart; plan: Plan | null | undefined }) {
  const run = useAnalysisRun();
  const kind = usePref('analyzeOnly');
  const batch = ofKind(o.pending, kind).slice(0, BATCH);
  // With nothing to train this is the one thing to do, and the button stands on the felt.
  if (!o.pending.length || !adviceOf(o, plan) || run.running) return null;
  return (
    <>
      <AnalyzeOnly waiting={o.pending} />
      {batch.length > 0 && (
        <button
          type="button"
          className="secondary"
          onClick={() => {
            startAnalysis(batch);
            go('games');
          }}
        >
          Analyze {gamesOfKind(batch.length, kind)} (about {estimateMinutes(batch.length)} min)
        </button>
      )}
    </>
  );
}

/** Different advice that came while the page was open. It waits, so the headline stays (D-471). */
function Later({ advice, onShow }: { advice: Advice; onShow: () => void }) {
  return (
    <p className="small" data-testid="plan-later">
      New since you opened this page:{' '}
      <button type="button" className="link-button" onClick={onShow}>
        {advice.kind === 'win'
          ? `win your game against ${advice.slipped.game.opponent}`
          : advice.kind === 'plan' && planText(advice.plan).title}
      </button>
    </p>
  );
}

/** Beside another first step: the puzzles that wait. */
const DailyButton = () => (
  <button type="button" className="secondary" onClick={() => go('puzzles', { session: 'daily' })}>
    Daily puzzles
  </button>
);

/** The training priority (D-251): what, why, whether it gets better, and the exercise. */
function PlanStep({ o, plan, later }: { o: HomeStart; plan: Plan; later: ReactNode }) {
  const text = planText(plan);
  return (
    <Felt
      title={text.title}
      position={planPosition(plan)}
      actions={
        <>
          <button
            type="button"
            className="big"
            onClick={() => (window.location.hash = planHref(plan))}
          >
            {text.action}
          </button>
          {o.next && <DailyButton />}
        </>
      }
      more={
        <>
          <Today />
          <p className="small" data-testid="plan-trend">
            {text.basis} {text.trend}
          </p>
          {later}
        </>
      }
    >
      <p data-testid="plan-evidence">{text.evidence}</p>
    </Felt>
  );
}

/**
 * A game that was winning and not won: once a day the first thing to do (D-525), because wins
 * that slip cost many times more than any one weakness. The usual advice comes after it.
 */
function WinStep({
  o,
  slipped: { game, from, win },
  plan,
  conversion,
  later,
}: {
  o: HomeStart;
  slipped: SlippedGame;
  plan: Plan | null | undefined;
  conversion: Conversion | undefined;
  later: ReactNode;
}) {
  const position = useMemo(() => {
    const plies = pliesFromPgn(game.pgn);
    return { fen: plies[from]!.fenBefore, lastMove: plies[from - 1]?.uci };
  }, [game, from]);
  const next = plan && !doneToday(plan) ? plan : null;
  return (
    <Felt
      title="Win this game"
      position={{
        ...position,
        color: game.color,
        label: `You were winning here against ${game.opponent}. ${game.color === 'black' ? 'Black' : 'White'} to move.`,
        href: hrefFor('win', { game: game.id }),
      }}
      actions={
        <>
          <button type="button" className="big" onClick={() => go('win', { game: game.id })}>
            Play it out
          </button>
          {o.next && <DailyButton />}
        </>
      }
      more={
        <>
          <Today />
          <p className="small" data-testid="win-why">
            {conversion &&
              `You were winning in ${conversion.winning} games and didn't win ${conversion.winning - conversion.won} of them.`}
          </p>
          {later ??
            (next && (
              <p className="small">
                After this: <a href={planHref(next)}>{planText(next).later}</a>
              </p>
            ))}
        </>
      }
    >
      <p data-testid="plan-evidence">
        You were winning here against {game.opponent} on {day(game.playedAt)} ({Math.round(win)}%),
        and {game.result === 'draw' ? 'drew' : 'lost'}. Play on from here against Stockfish: stay
        winning for {WIN_BACK_MOVES} moves.
      </p>
    </Felt>
  );
}

/** The next puzzle on the board: the daily training, when no advice comes first. */
function DailyStep({
  o,
  next: m,
  game,
  plan,
  later,
}: {
  o: HomeStart;
  next: StoredMistake;
  /** The game the puzzle is from. */
  game: Game | null;
  plan: Plan | null | undefined;
  later: ReactNode;
}) {
  const color = m.fenBefore.split(' ')[1] === 'b' ? 'black' : 'white';
  const side = color === 'black' ? 'Black' : 'White';
  // Only repeats are left: then those are the training (D-652).
  const training = { session: o.waiting.fresh ? 'daily' : 'repeats', first: m.id };
  const move = Math.floor(m.ply / 2) + 1;
  return (
    <Felt
      title={`Find a better move for ${side}`}
      position={{
        fen: m.fenBefore,
        color,
        label: `Start training with this position. ${side} to move.`,
        href: hrefFor('puzzles', training),
      }}
      actions={
        <button type="button" className="big" onClick={() => go('puzzles', training)}>
          Start training
        </button>
      }
      more={
        <>
          <Today />
          <p className="small">Waiting: {describeWaiting(o.waiting)}.</p>
          {later ??
            (o.analyzed >= MIN_PEER_GAMES && !(plan && !doneToday(plan)) && (
              <p className="small" data-testid="plan-note">
                {plan === undefined
                  ? 'Comparing you with your opponents to find what to work on...'
                  : plan && isWeakness(plan)
                    ? `Today's ${FOCUS_LENGTH} for "${plan.priority.insight.title}" are done. This is your daily training.`
                    : 'Nothing stands out right now, so your newest games come first.'}
              </p>
            ))}
        </>
      }
    >
      <p>
        {game
          ? `You went wrong here on move ${move} against ${game.opponent}, on ${day(game.playedAt)}.`
          : `You went wrong here on move ${move}.`}
      </p>
    </Felt>
  );
}

/** What a login brings to a new device, and what it doesn't (D-630). */
export function WhatIsMissing() {
  return (
    <p>
      Your puzzles and progress came with your account. Deja vu, Openings, Progress and the game
      reviews need your games too. <WhereGamesAre />
    </p>
  );
}

/**
 * Tells the player the one thing to do next, with a button that does it.
 * This is the answer to "I imported my games and nothing happened": the app always
 * says where you are in import, analyze, train (Nielsen heuristics 1 and 6).
 * `plan` is the training priority: undefined while it is worked out, null when there is none.
 */
export function NextStep({
  o,
  plan,
  conversion,
}: {
  o: HomeStart;
  plan: Plan | null | undefined;
  /** How many winning positions were won, once it is known. */
  conversion: Conversion | undefined;
}) {
  const run = useAnalysisRun();
  const { showAnalysis, advice, ...steady } = useSteadyAdvice(adviceOf(o, plan), run.running);
  const kind = usePref('analyzeOnly');
  const pending = ofKind(o.pending, kind);
  const waitingGame = o.pending[0];
  const lastGame = useMemo(() => endOf(waitingGame), [waitingGame]);

  if (showAnalysis && run.progress) {
    const left = minutesLeft(run.progress);
    return (
      <Felt
        title="Analyzing your games"
        position={lastGame}
        actions={
          <button type="button" onClick={() => go('games')}>
            See progress
          </button>
        }
      >
        <progress value={run.progress.done} max={run.progress.total} aria-label="Games analyzed" />
        <p>
          {run.progress.done} of {run.progress.total} done
          {left !== null && `, about ${left} min left`}. Stockfish runs on your computer, so keep
          this tab open. You can look around meanwhile.
        </p>
      </Felt>
    );
  }

  // After a login on a new device (D-630).
  if (!advice && o.toFetch.length)
    return (
      <Felt title="Get your games" actions={<FetchGames names={o.toFetch} className="big" />}>
        <WhatIsMissing />
      </Felt>
    );

  if (!advice && !o.games)
    return (
      <Felt
        title="Train on the mistakes you keep making"
        position={{
          fen: EXAMPLE_FEN,
          color: 'white',
          label: 'An example position. Your own mistakes will show up here.',
        }}
        actions={
          <>
            <button type="button" className="big" onClick={() => go('import')}>
              Import games
            </button>
            <DemoButton />
          </>
        }
      >
        <p>
          Movetrace finds the mistakes in your own Chess.com games, turns them into puzzles, and
          brings them back on a schedule until you get them right. Free, with no limit on games and
          no account needed.
        </p>
      </Felt>
    );

  // Without a single analyzed game the choice has to show, also when it leaves nothing.
  if (!advice && (pending.length || (o.pending.length && !o.analyzed))) {
    const batch = pending.slice(0, nextBatch(o.analyzed));
    return (
      <Felt
        title="Analyze your games"
        position={lastGame}
        actions={
          <>
            {batch.length > 0 && (
              <button
                type="button"
                className="big"
                onClick={() => {
                  startAnalysis(batch);
                  go('games');
                }}
              >
                Analyze {batch.length === pending.length ? 'them' : `the newest ${batch.length}`}
              </button>
            )}
            <AnalyzeOnly waiting={o.pending} />
          </>
        }
      >
        <p>
          Step 2 of 3. {batch.length ? gamesOfKind(pending.length, kind) : `No ${kind} games`}{' '}
          {pending.length === 1 ? 'is' : 'are'} waiting. Stockfish checks every move to find your
          blunders, mistakes and missed wins.
          {batch.length > 0 &&
            `About ${estimateMinutes(batch.length)} min for ${gamesOfKind(batch.length, kind)} on this computer.`}
        </p>
      </Felt>
    );
  }

  const later = steady.later && <Later advice={steady.later} onShow={steady.showLater} />;
  if (advice?.kind === 'win')
    return (
      <WinStep o={o} slipped={advice.slipped} plan={plan} conversion={conversion} later={later} />
    );
  if (advice?.kind === 'plan') return <PlanStep o={o} plan={advice.plan} later={later} />;
  if (advice)
    return <DailyStep o={o} next={advice.next} game={advice.game} plan={plan} later={later} />;

  return (
    <Felt
      title="All caught up"
      actions={
        <button type="button" onClick={() => go('puzzles', { lichess: 'auto' })}>
          Practice with Lichess puzzles
        </button>
      }
      more={<Today />}
    >
      <p>
        Play some games, then add them with &quot;Import newest games&quot; below. Puzzles you
        solved come back on a schedule. Until then you can train the same ideas with puzzles from
        other people&apos;s games.
      </p>
    </Felt>
  );
}

/**
 * "Try it with sample games": 150 games of one player that ship with the app, already analyzed, so nobody
 * needs a Chess.com username or minutes of analysis to see what it does (D-570).
 */
export function DemoButton() {
  const [state, setState] = useState<{ done?: string; error?: string } | null>(null);
  const loading = !!state && !state.error;
  return (
    <>
      <button
        type="button"
        className="secondary"
        data-testid="try-sample"
        disabled={loading}
        onClick={() => {
          setState({ done: '' });
          // Loaded now and not with the page: only the demo needs it.
          import('../games/demo')
            .then(({ loadDemo }) =>
              loadDemo((done, total) => setState({ done: ` ${done} of ${total}` })),
            )
            .then(() => go('dejavu'))
            .catch((err: unknown) =>
              setState({ error: err instanceof Error ? err.message : String(err) }),
            );
        }}
      >
        {loading ? `Loading sample games...${state.done}` : 'Try it with sample games'}
      </button>
      {state?.error && (
        <p className="result-loss" role="alert">
          {state.error}
        </p>
      )}
    </>
  );
}
