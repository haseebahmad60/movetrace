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
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { day } from '../dates';
import { defaultPoolSize } from '../engine/settings';
import { measuredSecondsPerGame, minutesLeft, startAnalysis, useAnalysisRun } from '../engine/run';
import { importSample } from '../importer';
import { go, hrefFor } from '../nav';
import { doneToday, isWeakness, planHref, type Plan } from '../plan';
import { usePref } from '../prefs';
import { loadProgress } from '../progress';
import type { HomeStart } from '../stats';
import './board-colors.css';
import type { HomePosition } from './HomeBoard';
import { loadable } from './loadable';
import { planPosition, planText } from './plan-text';
import { Trace } from './Trace';

/**
 * The board is a big part of the code, so the text and the button don't wait for it (D-068).
 * It is asked for right away, so it arrives together with the player's games. When that
 * fails, the board on the page asks again.
 */
const HomeBoard = loadable(() => import('./HomeBoard').then((m) => m.default), <EmptyBoard />);
HomeBoard.load().catch(() => undefined);

/** About how long one game takes on one engine: the Phase B benchmark, less 30% since D-524. */
const SECONDS_PER_GAME = 16;
/** Analyze at most this many games per click, newest first, so the first results come fast. */
export const BATCH = 50;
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
const SAMPLE_FEN = 'r1bqkb1r/ppp2ppp/2n2n2/3pp1N1/2B1P3/8/PPPP1PPP/RNBQK2R w KQkq - 0 5';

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
export function AnalyzeMore({ o }: { o: HomeStart }) {
  const run = useAnalysisRun();
  const batch = o.pending.slice(0, BATCH);
  // Without puzzles this is the one thing to do, and the button stands on the felt.
  if (!batch.length || !o.next || run.running) return null;
  return (
    <button
      type="button"
      className="secondary"
      onClick={() => {
        startAnalysis(batch);
        go('games');
      }}
    >
      Analyze {batch.length} more {batch.length === 1 ? 'game' : 'games'} (about{' '}
      {estimateMinutes(batch.length)} min)
    </button>
  );
}

/** After this long the player reads or is about to click, so the felt stays as it is. */
const SETTLE_MS = 4_000;

/** What makes two pieces of advice the same one, whatever their numbers say. */
const adviceId = (p: Plan | null | undefined) =>
  p ? (isWeakness(p) ? p.priority.insight.id : p.priority.spot.key) : null;

/**
 * The advice to show. Working it out can take seconds, and a headline that changes under
 * the mouse is worse than an older one. So after the first seconds only its numbers change,
 * and a different advice waits behind a link (D-471).
 */
function useSteadyPlan(plan: Plan | null | undefined) {
  const [kept, setKept] = useState<{ plan: Plan | null | undefined } | null>(null);
  const newest = useRef(plan);
  useEffect(() => {
    newest.current = plan;
  });
  useEffect(() => {
    const timer = setTimeout(() => setKept({ plan: newest.current }), SETTLE_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!kept || !plan || adviceId(kept.plan) === adviceId(plan)) return { plan, later: null };
  const later = (
    <p className="small" data-testid="plan-later">
      New since you opened this page:{' '}
      <button type="button" className="link-button" onClick={() => setKept({ plan })}>
        {planText(plan).title}
      </button>
    </p>
  );
  return { plan: kept.plan, later };
}

/** Beside another first step: the puzzles that wait. */
const DailyButton = () => (
  <button type="button" className="secondary" onClick={() => go('puzzles', { session: 'daily' })}>
    Daily review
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
  plan,
  conversion,
}: {
  o: HomeStart & { slipped: NonNullable<HomeStart['slipped']> };
  plan: Plan | null | undefined;
  conversion: Conversion | undefined;
}) {
  const { game, from, win } = o.slipped;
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
          {next && (
            <p className="small">
              After this: <a href={planHref(next)}>{planText(next).later}</a>
            </p>
          )}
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
  plan,
  later,
}: {
  o: HomeStart & { next: NonNullable<HomeStart['next']> };
  plan: Plan | null | undefined;
  later: ReactNode;
}) {
  const { next: m, nextGame: game } = o;
  const color = m.fenBefore.split(' ')[1] === 'b' ? 'black' : 'white';
  const side = color === 'black' ? 'Black' : 'White';
  const first = { first: m.id };
  const move = Math.floor(m.ply / 2) + 1;
  return (
    <Felt
      title={`Find a better move for ${side}`}
      position={{
        fen: m.fenBefore,
        color,
        label: `Start training with this position. ${side} to move.`,
        href: hrefFor('puzzles', first),
      }}
      actions={
        <button type="button" className="big" onClick={() => go('puzzles', first)}>
          Start training
        </button>
      }
      more={
        <>
          <Today />
          <p className="small">Waiting: {describeWaiting(o.waiting)}.</p>
          {later ??
            (o.analyzed >= MIN_PEER_GAMES && (
              <p className="small" data-testid="plan-note">
                {plan === undefined
                  ? 'Comparing you with your opponents to find what to work on...'
                  : plan && isWeakness(plan)
                    ? `Today's ${FOCUS_LENGTH} for "${plan.priority.insight.title}" are done. This is your daily training.`
                    : 'Nothing stands out right now, so your worst mistakes from recent games come first.'}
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

/**
 * Tells the player the one thing to do next, with a button that does it.
 * This is the answer to "I imported my games and nothing happened": the app always
 * says where you are in import, analyze, train (Nielsen heuristics 1 and 6).
 * `plan` is the training priority: undefined while it is worked out, null when there is none.
 */
export function NextStep({
  o,
  plan: newest,
  conversion,
}: {
  o: HomeStart;
  plan: Plan | null | undefined;
  /** How many winning positions were won, once it is known. */
  conversion: Conversion | undefined;
}) {
  const run = useAnalysisRun();
  const { plan, later } = useSteadyPlan(newest);
  const waitingGame = o.pending[0];
  const lastGame = useMemo(() => endOf(waitingGame), [waitingGame]);

  if (run.running && run.progress) {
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

  if (!o.games)
    return (
      <Felt
        title="Train on the mistakes you keep making"
        position={{
          fen: SAMPLE_FEN,
          color: 'white',
          label: 'An example position. Your own mistakes will show up here.',
        }}
        actions={
          <>
            <button type="button" className="big" onClick={() => go('import')}>
              Import games
            </button>
            <SampleButton />
          </>
        }
      >
        <p>
          Step 1 of 3: import your games from Chess.com. Then Movetrace analyzes them and turns your
          mistakes into puzzles. Nothing to install, no account needed.
        </p>
      </Felt>
    );

  // Puzzles first: a player with years of games would otherwise be told to analyze for
  // weeks and never to train (D-192).
  if (o.pending.length && !o.next) {
    const batch = o.pending.slice(0, nextBatch(o.games - o.pending.length));
    return (
      <Felt
        title="Analyze your games"
        position={lastGame}
        actions={
          <button
            type="button"
            className="big"
            onClick={() => {
              startAnalysis(batch);
              go('games');
            }}
          >
            Analyze {batch.length === o.pending.length ? 'them' : `the newest ${batch.length}`}
          </button>
        }
      >
        <p>
          Step 2 of 3. {o.pending.length} {o.pending.length === 1 ? 'game is' : 'games are'}{' '}
          waiting. Stockfish checks every move to find your blunders, mistakes and missed wins.
          About {estimateMinutes(batch.length)} min for {batch.length}{' '}
          {batch.length === 1 ? 'game' : 'games'} on this computer.
        </p>
      </Felt>
    );
  }

  if (o.slipped)
    return <WinStep o={{ ...o, slipped: o.slipped }} plan={plan} conversion={conversion} />;
  if (plan && !doneToday(plan)) return <PlanStep o={o} plan={plan} later={later} />;
  if (o.next) return <DailyStep o={{ ...o, next: o.next }} plan={plan} later={later} />;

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
 * "Try it with sample games": loads a month of real games that ship with the app and
 * starts the analysis, so nobody needs a Chess.com username to see it work.
 */
export function SampleButton() {
  const [state, setState] = useState<'idle' | 'loading' | string>('idle');
  return (
    <>
      <button
        type="button"
        className="secondary"
        data-testid="try-sample"
        disabled={state === 'loading'}
        onClick={() => {
          setState('loading');
          importSample()
            .then((games) => {
              startAnalysis(games);
              go('games');
            })
            .catch((err: unknown) => setState(err instanceof Error ? err.message : String(err)));
        }}
      >
        {state === 'loading' ? 'Loading sample games...' : 'Try it with sample games'}
      </button>
      {state !== 'idle' && state !== 'loading' && (
        <p className="result-loss" role="alert">
          {state}
        </p>
      )}
    </>
  );
}
