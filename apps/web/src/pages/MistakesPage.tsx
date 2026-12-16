import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Chess } from 'chess.js';
import { mistakeInsights } from '@movetrace/core';
import { Board } from '../components/Board';
import { WeakSpots } from '../components/WeakSpots';
import { db, type StoredMistake } from '../db';
import { go, hrefFor } from '../nav';

const KIND_LABEL = { blunder: 'Blunder', mistake: 'Mistake', missed_win: 'Missed win' } as const;

/** "e2e4" to "e4" in the mistake's position, so moves read like they do on Chess.com. */
function toSan(fen: string, uci: string): string {
  try {
    return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
      .san;
  } catch {
    return uci;
  }
}

/** Seconds as a chess clock shows them: 556 becomes "9:16". */
function clock(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function moveLabel(m: StoredMistake): string {
  return `${Math.floor(m.ply / 2) + 1}${m.ply % 2 ? '...' : '.'}`;
}

export function MistakesPage({ params }: { params: URLSearchParams }) {
  const gameId = params.get('game');
  const data = useLiveQuery(async () => {
    const mistakes = gameId
      ? await db.mistakes.where('gameId').equals(gameId).toArray()
      : await db.mistakes.toArray();
    const game = gameId ? await db.games.get(gameId) : undefined;
    return { mistakes, game };
  }, [gameId]);
  const [selected, setSelected] = useState<StoredMistake | null>(null);

  if (!data) return <p className="muted">Loading...</p>;
  const { mistakes, game } = data;
  const sorted = gameId
    ? [...mistakes].sort((a, b) => a.ply - b.ply)
    : [...mistakes].sort((a, b) => b.drop - a.drop);

  const counts = { blunder: 0, mistake: 0, missed_win: 0 };
  for (const m of sorted) counts[m.kind]++;

  return (
    <section>
      <h1>Mistakes</h1>
      {game && (
        <p className="card">
          Showing one game: {game.result} vs {game.opponent},{' '}
          {new Date(game.playedAt).toLocaleDateString()}.{' '}
          <a href={game.url} target="_blank" rel="noreferrer">
            Open on Chess.com
          </a>{' '}
          · <a href={hrefFor('mistakes')}>Show all games</a>
        </p>
      )}

      {!sorted.length ? (
        <div className="card">
          {gameId ? (
            <p>No mistakes in this game. Well played.</p>
          ) : (
            <>
              <p>No mistakes yet. They appear here once your games are analyzed.</p>
              <button type="button" onClick={() => go('games')}>
                Go to Games
              </button>
            </>
          )}
        </div>
      ) : (
        <>
          <p>
            {counts.blunder} blunders · {counts.mistake} mistakes · {counts.missed_win} missed wins
            <span className="muted"> · click a row to see the position</span>
          </p>
          {!gameId && <WeakSpots insights={mistakeInsights(sorted)} />}
          <div className="puzzle">
            <table className="table">
              <thead>
                <tr>
                  <th>Kind</th>
                  <th>You played</th>
                  <th>Better was</th>
                  <th title="Your chance of winning before and after the move">Win chance</th>
                  <th>Phase</th>
                  <th title="Time left on your clock">Clock</th>
                  <th>Motifs</th>
                </tr>
              </thead>
              <tbody>
                {sorted.slice(0, 300).map((m) => (
                  <tr
                    key={m.id}
                    className={selected?.id === m.id ? 'selected-row' : 'clickable-row'}
                    onClick={() => setSelected(m)}
                    tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && setSelected(m)}
                  >
                    <td className={`kind-${m.kind}`}>{KIND_LABEL[m.kind]}</td>
                    <td>
                      {moveLabel(m)} {m.playedSan}
                    </td>
                    <td>{toSan(m.fenBefore, m.bestUci)}</td>
                    <td>
                      {Math.round(m.winBefore)}% → {Math.round(m.winAfter)}%
                    </td>
                    <td className="cap">{m.phase}</td>
                    <td>{m.clockSeconds === null ? '' : clock(m.clockSeconds)}</td>
                    <td>{m.motifs.join(', ').replaceAll('_', ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {selected && (
              <div className="puzzle-side">
                <Board
                  fen={selected.fenBefore}
                  orientation={selected.fenBefore.split(' ')[1] === 'b' ? 'black' : 'white'}
                  arrow={selected.bestUci}
                  lastMove={null}
                />
                <p>
                  You played <strong>{selected.playedSan}</strong>. The arrow shows{' '}
                  <strong>{toSan(selected.fenBefore, selected.bestUci)}</strong>, which was better.
                </p>
                {!gameId && (
                  <a href={hrefFor('mistakes', { game: selected.gameId })}>
                    All mistakes from this game
                  </a>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
