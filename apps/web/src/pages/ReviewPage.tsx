import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import {
  ERROR_LABELS,
  moveTimes,
  pliesFromPgn,
  reviewGame,
  type Color,
  type Game,
} from '@movetrace/core';
import { BoardPlaceholder, BoardStage } from '../components/BoardStage';
import { DeepScanControl } from '../components/review/DeepScan';
import { useLearn } from '../components/review/useLearn';
import { db, type DeepScan } from '../db';
import { useGameReview, type GameReviewAnalysis } from '../engine/review';
import { go as goTo, hrefFor } from '../nav';
import { loadOpeningNames, withoutEco, type OpeningNames } from '../opening-names';
import { reportError } from '../errors';
import { slippedGame } from '../slipped-wins';
import { Reviewing } from '../components/review/Reviewing';
import { ReviewView, type Place } from '../components/review/ReviewView';
import '../components/review/review.css';

/**
 * Game review (decisions D-051 and D-052). Like Chess.com's Game Review: the whole game is
 * analyzed first, then a summary opens, and from there you walk through the moves. No engine
 * runs while you step, so it never waits.
 */
export function ReviewPage({ gameId, ...place }: { gameId: string } & Place) {
  const [attempt, setAttempt] = useState(0);
  return (
    <ReviewLoader
      key={attempt}
      gameId={gameId}
      place={place}
      onRetry={() => setAttempt((n) => n + 1)}
    />
  );
}

function ReviewLoader({
  gameId,
  place,
  onRetry,
}: {
  gameId: string;
  place: Place;
  onRetry: () => void;
}) {
  const state = useGameReview(gameId);
  if (state.status === 'loading') return <EmptyReview />;
  if (state.status === 'analyzing')
    return <Reviewing game={state.game} progress={state.progress} />;
  if (state.status === 'ready')
    return <Review game={state.game} analysis={state.analysis} place={place} />;
  return (
    <section className="page-column">
      <h1>Game review</h1>
      {state.status === 'missing' ? (
        <p>This game isn&apos;t in this browser. Import it first.</p>
      ) : state.status === 'empty' ? (
        <p>This game ended before the first move, so there is nothing to review.</p>
      ) : (
        <>
          <p className="error" role="alert">
            Stockfish stopped before the review was done: {state.message}
          </p>
          <p className="muted">
            The positions already analyzed are kept. Trying again only analyzes the rest.
          </p>
          <button type="button" onClick={onRetry}>
            Try again
          </button>
        </>
      )}
      <p>
        <a href={hrefFor('games')}>Back to your games</a>
      </p>
    </section>
  );
}

/** The page with nothing in it yet, so it doesn't jump when the review is there. */
function EmptyReview() {
  return (
    <section className="review-page">
      <BoardStage
        board={<BoardPlaceholder />}
        panelLabel="Game review"
        panel={
          <>
            <h1 className="sr-only">Game review</h1>
            <p className="muted status-wait">Loading...</p>
          </>
        }
      />
    </section>
  );
}

/** The opening names, or none if the file can't be loaded: the review works without them. */
function useOpeningNames(): OpeningNames | null {
  const [names, setNames] = useState<OpeningNames | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadOpeningNames()
      .catch((err: unknown): OpeningNames => {
        reportError(err, 'Opening names in the review');
        return {};
      })
      .then((n) => !cancelled && setNames(n));
    return () => {
      cancelled = true;
    };
  }, []);
  return names;
}

/** Everything about the game that stays while you go from the summary to the moves and back. */
function Review({
  game,
  analysis,
  place,
}: {
  game: Game;
  analysis: GameReviewAnalysis;
  place: Place;
}) {
  const openings = useOpeningNames();
  // A scan that finishes while the page is open shows up here, but the review only changes
  // when you ask for it: you may be in the middle of a question (D-371).
  const saved = useLiveQuery(() => db.gameReviews.get(game.id), [game.id]);
  const deep = saved?.deep ?? analysis.deep;
  const [showDeep, setShowDeep] = useState(!!analysis.deep);
  if (!openings) return <EmptyReview />;
  return (
    <ReviewReport
      key={showDeep ? 'deep' : 'normal'}
      game={game}
      analysis={analysis}
      deep={deep}
      showDeep={showDeep && !!deep}
      onShowDeep={(on) => {
        setShowDeep(on);
        // The other scan has other key moves, so it starts with its own summary.
        if (place.ply !== null || place.learning) goTo('review', { game: game.id });
      }}
      place={place}
      openings={openings}
    />
  );
}

function ReviewReport({
  game,
  analysis,
  deep,
  showDeep,
  onShowDeep,
  place,
  openings,
}: {
  game: Game;
  analysis: GameReviewAnalysis;
  deep: DeepScan | undefined;
  /** The review is built from the deep scan instead of the normal one. */
  showDeep: boolean;
  onShowDeep: (on: boolean) => void;
  place: Place;
  openings: OpeningNames;
}) {
  const scan = showDeep && deep ? deep : analysis;
  const { review, normal, times } = useMemo(() => {
    const plies = pliesFromPgn(game.pgn);
    const nameOf = (key: string) => {
      const name = openings[key];
      return name && withoutEco(name);
    };
    const normal = reviewGame(plies, analysis.positions, nameOf);
    return {
      review: scan === analysis ? normal : reviewGame(plies, scan.positions, nameOf),
      normal,
      times: moveTimes(plies, game.timeControl),
    };
  }, [game, analysis, scan, openings]);
  const yourErrors = useMemo(
    () => review.moves.filter((m) => m.color === game.color && ERROR_LABELS.includes(m.label)),
    [review, game.color],
  );
  const learn = useLearn(yourErrors);
  const slipped = useLiveQuery(
    async () => !!slippedGame(game, (await db.analyses.get(game.id))?.positions),
    [game],
  );
  const [orientation, setOrientation] = useState<Color>(game.color);
  const tools = (
    <div className="review-tools" data-testid="deep-scan">
      {place.ply === null && !place.learning ? (
        <h1>Game review</h1>
      ) : (
        <>
          <a className="back-link" href={hrefFor('review', { game: game.id })}>
            Summary
          </a>
          <h1 className="sr-only">Game review</h1>
        </>
      )}
      <DeepScanControl game={game} ready={!!deep} showing={showDeep} onShow={onShowDeep} />
      <button
        type="button"
        className="secondary small-button"
        aria-label="Flip board"
        title="Flip board"
        onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
      >
        Flip
      </button>
    </div>
  );
  return (
    <ReviewView
      // Each step in the browser's history is its own view, with its own move on the board.
      key={`${place.ply}:${place.learning}`}
      game={game}
      review={review}
      normal={normal}
      times={times}
      scan={scan}
      place={place}
      learn={learn}
      errors={yourErrors}
      slipped={!!slipped}
      orientation={orientation}
      tools={tools}
    />
  );
}
