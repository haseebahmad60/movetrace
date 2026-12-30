import { useEffect, useState } from 'react';
import { showImported } from '../data/scope';
import { reportError } from '../errors';
import { hrefFor } from '../ui/nav';
import { clearImportResult, useImportRun } from './import-run';
import { findGame, type FoundGame } from './open-game';
import { OpenByLink } from './OpenByLink';

/** Where a shared or pasted link arrives (D-613). It goes on to the review by itself. */
export function OpenGamePage({ params }: { params: URLSearchParams }) {
  const id = params.get('game');
  const [attempt, setAttempt] = useState(0);
  return (
    <section className="page-column">
      <h1>Open a game</h1>
      {id ? (
        <Finding key={attempt} id={id} onRetry={() => setAttempt((n) => n + 1)} />
      ) : (
        <>
          <p>There is no link to a Chess.com game in this:</p>
          <blockquote>{params.get('text') || '(nothing)'}</blockquote>
          <p className="muted">
            On Chess.com, open the game, choose Share and copy its link. Then paste it here.
          </p>
          <OpenByLink />
        </>
      )}
      <p>
        <a href={hrefFor('games')}>See all your games</a>
      </p>
    </section>
  );
}

function Finding({ id, onRetry }: { id: string; onRetry: () => void }) {
  const run = useImportRun();
  const [answer, setAnswer] = useState<Exclude<FoundGame, { status: 'found' }> | null>(null);
  useEffect(() => {
    let left = false;
    findGame(id)
      .catch((err: unknown): FoundGame => {
        reportError(err, 'Opening a shared game');
        return { status: 'failed' };
      })
      .then((found) => {
        // The player may have gone to another page meanwhile.
        if (left) return;
        if (found.status !== 'found') return setAnswer(found);
        showImported(found.game.account);
        // In place of this page, so Back doesn't come here again.
        window.location.replace(hrefFor('review', { game: found.game.id }));
      });
    return () => {
      left = true;
      clearImportResult();
    };
  }, [id]);

  if (!answer)
    return (
      <p role="status" className="muted">
        {run.running && run.message ? run.message : 'Looking for the game...'}
      </p>
    );
  if (answer.status === 'no-account')
    return (
      <>
        <p role="status">Movetrace doesn&apos;t know your Chess.com name in this browser yet.</p>
        <p>
          <a href={hrefFor('import')}>Import your games</a>, then open the link again.
        </p>
      </>
    );
  return (
    <>
      {answer.status === 'failed' ? (
        <p role="status">{run.message ?? 'The game could not be opened.'}</p>
      ) : (
        <>
          <p role="status">This game is not in the games of {answer.names.join(' or ')}.</p>
          <p className="muted">
            If you just played it, Chess.com may not have published it yet. That can take from some
            minutes to some hours. Movetrace opens only your own games.
          </p>
        </>
      )}
      <button type="button" onClick={onRetry}>
        Try again
      </button>
    </>
  );
}
